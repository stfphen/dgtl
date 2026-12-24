// The desks in the copy given to other people (native/build-dmg.sh ships this file
// as profiles/index.js). DGTL's own only: a client's desk holds their strategy,
// rules, logo and photos, so it never goes in a public download.
// tests/portable.test.js pins the list.

import { dgtlGroupProfile } from "./dgtl-group.js";
import { influenceJournalProfile } from "./influence-journal.js";

export const PROFILES = Object.freeze([dgtlGroupProfile, influenceJournalProfile]);

export function profileById(id) {
  return PROFILES.find((profile) => profile.id === id || profile.slug === id) || null;
}
