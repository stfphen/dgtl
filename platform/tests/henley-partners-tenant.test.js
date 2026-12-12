import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { defaultTenant } from "../lib/defaultTenant.js";
import { getRenderableTenantConfig } from "../lib/store.js";
import { resolveDesign } from "../lib/tenantBuilder/designDirections.js";
import { sanitizeTenantConfig, validateTenantConfig } from "../lib/tenantValidation.js";
import { henleyPartnersTenant as henley } from "../lib/tenants/henleyPartners.js";

// Henley & Partners is a concept tenant for a firm that is not a client. These
// tests hold the line that makes it safe to keep in the repo: it inherits no
// Content Day copy (normalizeTenantConfig merges shallowly), it sells nothing,
// it says on the page that it is a concept, and it never goes live by itself.

function stringLeaves(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => stringLeaves(item, out));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => stringLeaves(item, out));
  return out;
}

test("henley-partners is a valid authority-template tenant", () => {
  const { ok, errors } = validateTenantConfig(henley);
  assert.equal(ok, true, JSON.stringify(errors));
  const sanitized = sanitizeTenantConfig(henley);
  assert.equal(sanitized.template, "authority");
  assert.equal(sanitized.slug, "henley-partners");
  assert.equal(sanitized.authority.narrative.length, 3);
  assert.equal(sanitized.design.direction, "editorial-minimal");
});

test("henley-partners inherits no Content Day copy", () => {
  // Every distinctive Content Day string (telephony setup excluded: it is
  // provider plumbing, not copy) must be absent from the Henley config.
  const { telephony: _telephony, ...contentDay } = defaultTenant;
  const contentDayCopy = new Set(stringLeaves(contentDay).filter((value) => value.length >= 12));
  const leaked = stringLeaves(henley).filter((value) => contentDayCopy.has(value));
  assert.deepEqual(leaked, [], `inherited default copy: ${leaked.join(" | ")}`);

  const serialized = JSON.stringify(henley);
  assert.ok(!serialized.includes("Content Day"), "mentions Content Day");
  assert.ok(!serialized.includes("$"), "carries a dollar price");
  assert.equal(henley.fundingPromo.enabled, false, "funding cross-sell must be off");
  assert.deepEqual(henley.contractorSettings.serviceAreas, []);
});

test("henley-partners sells nothing: one capture package, no links, no Stripe", () => {
  assert.equal(henley.packages.length, 1);
  const [pkg] = henley.packages;
  assert.equal(pkg.id, henley.defaultPackageId);
  assert.equal(pkg.action, "capture");
  assert.equal(pkg.paymentLink, "");
  assert.equal(pkg.bookingLink, "");
  assert.equal(pkg.stripe, undefined);
  assert.equal(pkg.price, "");
});

test("henley-partners says on the page that it is a concept", () => {
  // AuthorityMasthead renders authority.byline; SingleCta renders
  // checkout.disclaimer under the enquiry form.
  for (const text of [henley.authority.byline, henley.checkout.disclaimer]) {
    assert.match(text, /Concept by Oction/);
    assert.match(text, /Not affiliated with or endorsed by Henley & Partners/);
  }
  assert.match(henley.checkout.disclaimer, /do not reach Henley & Partners/);
});

test("henley-partners never goes live by itself", () => {
  assert.equal(henley.status, "draft");
  assert.deepEqual(henley.domains, []);

  // Not a built-in tenant: built-ins resolve by slug on every deploy with no
  // database row, which would publish this page.
  const storeSource = readFileSync(path.join(process.cwd(), "lib", "store.js"), "utf8");
  assert.ok(!storeSource.includes("henleyPartners"), "must not be registered in store.js builtInTenants");

  // Seeded only on request, and kept a draft.
  const seedSource = readFileSync(path.join(process.cwd(), "scripts", "seed-tenants.js"), "utf8");
  assert.match(seedSource, /config: henleyPartnersTenant, optIn: true/);
  assert.match(seedSource, /tenants\.filter\(\(\{ optIn \}\) => !optIn\)/);
});

test("henley-partners renders its own figures and steps, not invented ones", () => {
  const rendered = getRenderableTenantConfig(henley, "published");
  const narrative = rendered.authority.narrative.map((chapter) => chapter.body).join(" ");
  for (const figure of ["25+", "70+", "30,000+", "USD 15 bn"]) {
    assert.ok(narrative.includes(figure), `narrative lacks ${figure}`);
  }
  assert.equal(rendered.process.steps.length, 5);
  assert.equal(rendered.process.steps[0].body, "Private consultation with the advisory group");
  // No sourced answers exist, so no FAQ items (the template then hides the section).
  assert.deepEqual(rendered.faq.items, []);
  assert.deepEqual(rendered.references.testimonials, []);
});

test("henley-partners theme resolves to the concept palette", () => {
  const design = resolveDesign(henley.design);
  assert.equal(design.id, "editorial-minimal");
  assert.equal(design.vars["--fp-bg"], "#F7F7F7");
  assert.equal(design.vars["--fp-fg"], "#212529");
  assert.equal(design.vars["--fp-eyebrow-color"], "#405363");
  assert.match(design.vars["--fp-font-display"], /^'EB Garamond'/);
  assert.equal(henley.brand.primaryColor, "#405363");
});
