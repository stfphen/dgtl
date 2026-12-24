// False in the copy given to other people (native/build-dmg.sh): the server marks
// the page, and nothing in it offers or mentions the Claude chat.
export const HAS_CHAT = !document.documentElement.hasAttribute("data-portable");
