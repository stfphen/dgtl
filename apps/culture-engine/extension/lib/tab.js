// Culture Engine Capture — reading the tab. The page reader and the picker are
// injected only when the person asks (activeTab), never declared as content
// scripts, so the extension sees no page until it is told to.

export async function readTab(tabId, mode = "page", options = {}) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/extract.js"] });
  const [first] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (mode, options) => globalThis.CultureCapture.read(mode, options),
    args: [mode, options]
  });
  if (!first?.result) throw new Error("The page could not be read.");
  return first.result;
}

export async function startPicker(tabId, css, palette) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content/extract.js", "content/picker.js"] });
  await chrome.scripting.executeScript({ target: { tabId }, func: (css, palette) => globalThis.CulturePicker.start(css, palette), args: [css, palette] });
}

/** Chrome's own pages, the Web Store and other extensions cannot be read. */
export function unreadable(url) {
  return !/^(https?|file):/i.test(String(url || "")) || /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

export function readError(error) {
  const message = String(error?.message || error);
  if (/Cannot access|cannot be scripted|chrome:\/\/|extensions gallery|Missing host permission/i.test(message)) return "Chrome doesn't let extensions read this page.";
  return message;
}
