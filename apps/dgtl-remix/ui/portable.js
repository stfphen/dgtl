// False in the copy given to other people (native/build-dmg.sh): the server marks the
// page, and nothing in it offers YouTube links.
export const HAS_LINKS = !document.documentElement.hasAttribute("data-portable");
