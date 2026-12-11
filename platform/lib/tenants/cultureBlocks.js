import { dgtlGroupTenant } from "./dgtlGroup.js";
import { dmtvTenant } from "./dmtv.js";

// Code-side Culture Engine blocks, keyed by tenant slug.
//
// dgtl-group and dmtv are database rows, and production rows are edited in the
// Tenant Editor and never re-seeded, so a block added to a tenant module would
// not reach production on its own. The engine reads a tenant's stored
// `culture` block first and falls back to the one here; switching the engine
// on or off writes the block into the stored config, so from then on the
// stored copy wins. Add a tenant here only when its module carries a block.
export const CODE_CULTURE_BLOCKS = Object.freeze(
  Object.fromEntries([dgtlGroupTenant, dmtvTenant].filter((tenant) => tenant.culture).map((tenant) => [tenant.slug, tenant.culture]))
);
