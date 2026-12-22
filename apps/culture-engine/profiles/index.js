// Every desk the app can run. A new desk is a profile file here (an id, a brand
// and a culture block), never a change under lib/: a test keeps lib/ free of
// client names.

import { dgtlGroupProfile } from "./dgtl-group.js";
import { dmtvProfile } from "./dmtv.js";
import { henleyPartnersProfile } from "./henley-partners.js";
import { influenceJournalProfile } from "./influence-journal.js";
import { octionAgencyProfile } from "./oction-agency.js";
import { octionLabsProfile } from "./oction-labs.js";
import { yangProfile } from "./yang.js";

export const PROFILES = Object.freeze([dgtlGroupProfile, influenceJournalProfile, dmtvProfile, octionAgencyProfile, octionLabsProfile, henleyPartnersProfile, yangProfile]);

export function profileById(id) {
  return PROFILES.find((profile) => profile.id === id || profile.slug === id) || null;
}
