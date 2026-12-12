// Every desk the app can run. A new desk is a profile file here (an id, a brand
// and a culture block), never a change under lib/: a test keeps lib/ free of
// client names.

import { dgtlGroupProfile } from "./dgtl-group.js";
import { dmtvProfile } from "./dmtv.js";
import { yangProfile } from "./yang.js";

export const PROFILES = Object.freeze([dgtlGroupProfile, dmtvProfile, yangProfile]);

export function profileById(id) {
  return PROFILES.find((profile) => profile.id === id || profile.slug === id) || null;
}
