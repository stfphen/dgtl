# Culture Engine Capture

A Chrome extension (Manifest V3, Chrome 116+) that sends what you are reading to a Culture Engine
desk. It reads the page, lets you fix the headline, source, text and reference image, and posts it
to the app running on this Mac. The app scores it, packages it and puts it in Review. Nothing is
posted anywhere else.

## Install and pair

1. Open `chrome://extensions`, switch on **Developer mode** and choose **Load unpacked**. Pick this
   `extension` folder.
2. In Culture Engine, open **Settings > Browser extension > Show pairing code** and copy the code.
3. Paste it into the extension's options page, which opens by itself on first install. You can
   also right-click the toolbar icon and choose **Options**.

A code looks like `ce1-<port>-<64 hex>`. The port comes with it, so the `npm run dev` copy (8792)
pairs the same way as the app (8791). **New code** in Settings replaces the token, and the
extension then asks to be paired again.

The `npm run dev` copy keeps its own data, so what you send there never shows in the everyday app.
Paired with it, the popup and options page say **Test copy** and offer to pair with the app. If the
paired copy is not running but the app is open on 8791, the extension says that and asks for the
app's code, rather than just "not answering".

## Use it

| | |
|---|---|
| Toolbar button, **Alt+Shift+C** | the capture panel: Page, Selection, Section or Image, then the desk, categories and Send |
| **Pick a section**, **Alt+Shift+S** | highlight-and-click; ↑ wider, ↓ narrower, Enter or click to capture, Esc to leave |
| Right-click | send this page, the selection, an image or a link; or pick a section |

Shortcuts can be changed at `chrome://extensions/shortcuts`.

## How a page is read

`content/extract.js` is injected only into the tab you invoke it on (`activeTab`), and only when
you do. It reads in this order:

1. **A site reader** when there is one.
   - **Reddit:** the thread's `.json`, with the top comments.
   - **X:** both its older `data-testid` markup and its newer plain-`<article>` markup.
   - **Instagram.**
   - **TikTok:** the page's rehydration data.
   - **YouTube:** watch pages, Shorts and video cards.
   - **LinkedIn** and **Bluesky.**
   - **Threads, Facebook and Mastodon:** through their meta tags, used only when those tags match
     the address. Single-page apps leave old ones behind.
2. **Otherwise the page itself:**
   - JSON-LD;
   - Open Graph;
   - the block holding most of the paragraph text.

   Page furniture is skipped: nav, share bars, related links, comments, Wikipedia's references.
   A headline is used only if the page actually shows it.

The picker (`content/picker.js`) draws its overlay in a closed shadow root, built without HTML
strings so pages that enforce Trusted Types accept it. On a feed it snaps to a whole post or card.

## Files

| | |
|---|---|
| `manifest.json` | permissions: `activeTab`, `scripting`, `contextMenus`, `storage`; hosts: `127.0.0.1` and `localhost` only |
| `background.js` | service worker: menus, shortcuts, the badge, injecting the reader and picker, sending |
| `lib/api.js` | calls the app with the capture token (no cookies) |
| `lib/pairing.js`, `lib/settings.js` | parse a pairing code; store the port, token, last desk and recent sends |
| `lib/tab.js`, `lib/tokens.js` | inject the reader and picker; resolve the brand tokens the picker is drawn with |
| `content/` | the page reader and the section picker |
| `popup/`, `options/` | the capture panel and the pairing page |
| `styles/dgtl-tokens.css` | a copy of `ui/dgtl-tokens.css`; `tests/capture-extension.test.js` fails if they differ |
| `fonts/` | Manrope (OFL) |
| `icons/` | drawn from `assets/brand/app-icon.svg` by `node scripts/extension-icons.mjs` |

Stylesheets name no colours: every value comes from the token copy, and the same test checks that.

## What the app does with it

`POST /api/capture` (see `lib/capture.js`). The capture token opens only that route and
`GET /api/capture/desks`.
- Posts from Reddit and the social networks come in as social items. Their rights note is
  commentary and link reference only, and their media is never reposted.
- The reference image is kept with the story and never drawn into a graphic.
- When the extension sent the text, the app does not fetch the page again. When it did not, the
  page is fetched through the app's SSRF guard.
