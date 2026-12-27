# DGTL Software — the suite site

The front door for DGTL's creative software: one boxed product per app, a page for each, and one
download page for every installer. Static HTML, CSS and vanilla JS. No build step.

The design reference is **dgtl.mov**, the ClipVault site (`site/` in `stfphen/dgtl-mov`).
`assets/dgtl.css`, `assets/marketing.css` and `assets/site.js` are copies of that site's files, so
every component on dgtl.mov is available here under the same class names.

```text
sites/dgtl-suite/
  index.html              the suite: the store (hero), the eight apps, how they connect
  download/index.html     every app's installer and release facts, from the manifest
  apps/<slug>/index.html  one marketing page per app
  sitemap.xml robots.txt  what search engines read; add a row to the sitemap for every new page
  releases/suite.json     the single source of release truth
  tools/refresh-releases.py   rewrites suite.json from the app checkouts
  assets/
    dgtl.css marketing.css site.js   copied from dgtl.mov, do not fork per page
    suite.css             the box, app-page hero, release rows
    suite.js              fills release facts and download rows from suite.json
    store/                the 3D store on the home page (see below)
    boxes/<slug>.svg      cover illustration for each box
    brand/                DGTL wordmark and spark
```

## Run it

```bash
python3 -m http.server 8911 --directory sites/dgtl-suite
```

Pages fetch `releases/suite.json`, so serve over HTTP.

## Rules

- **Links are relative** (`../../assets/dgtl.css`), never root-absolute, so the site works at a
  domain root and under a subfolder. Each page sets `<body data-root="…">` to the path back to
  the site root (`""` on the home page, `"../"` in `download/`, `"../../"` in `apps/<slug>/`).
- **No release fact is typed into a page.** Version, commit, date, size and checksum come from
  `releases/suite.json` through `data-suite-app` / `data-suite-field` and `data-suite-download`
  (see the header of `assets/suite.js`). Give each filled element honest fallback text.
- **Tokens only.** Colours are the `dgtl.css` custom properties. Black and gold, Manrope. Gold is
  for the primary action and brand moments; states use `--success`/`--warning`/`--error`/`--info`.
- **Nothing invented.** No made-up stats, prices, testimonials, customer names, dates or features.
  Every claim on an app page traces to that app's README or source. If a feature is planned, say
  it is planned. An interface picture built in HTML is captioned as an illustration.
- **The only external request is Manrope from Google Fonts.** No hotlinked images, no analytics.
- Page-specific styles go in one `<style>` block in that page, with a per-app class prefix.

## Caching

`.htaccess` sends `no-cache` for pages, CSS and JS, so a browser checks for a newer copy on every
visit and an edit shows up as soon as it deploys. The `?v=2` on the stylesheet and script links
dates from the switch on 2026-12-24: it gets past copies saved under Hostinger's old 7-day default.
A new page should use the same links. The number does not need raising for ordinary edits.

## The store

The home page opens on a room drawn with three.js: the web and software floor of the DGTL tower at
`dgtl.wiki`, which links here. The eight boxes stand on a long desk under monitors full of code, with a
rack of servers beside them. Clicking a box takes it off the desk and opens that app's page. The middle
monitor runs a short picture of each app in turn, or of the box under the pointer. Phones get the same
boxes on a shelf unit under two monitors.

- `store.js` is the room, the boxes and the camera. `programs.js` is the eight short pictures for the
  middle monitor. They illustrate the job each app does; they are not screen recordings.
- The furniture, servers, neon and code follow `wiki/web.js`, `wiki/props.js` and `room/stage.js` on
  `dgtl.wiki`. `three.min.js` (r188, MIT, trimmed), `kit.js` and `boxes.webp` are copies from the studio's
  `room/` folder. The build of three.js is trimmed, so check that a class is exported before using it.
- **App names and links are read from the `#apps` list in `index.html`.** The list order is the order on
  the desk and must match `boxes.webp`.
- If a box design changes, redraw `boxes.webp`: 2184 x 1426, four to a row, each a 440 x 713 front
  followed by its 106 px spine.
- **No controls or captions over the room.** The owner removed the numbered buttons and changing app
  titles as clutter, and then the brick shop with its old television, both on 2026-12-24. A "See all
  eight" link appears for keyboard users, and when there is no 3D.
- **The words sell the work, not the packaging.** The owner dropped "The studio's tools, boxed" on 2026-12-24.
  The hero says "Idea in. Post out." Don't bring box, shelf or store wording back into the copy.
- Without WebGL or scripts, `still.webp` or `still-tall.webp` shows instead and every link still works.
  Reduced motion gets a still room, and a box opens its page at once.
- The room stops drawing when it is off screen, and drops resolution and then its floor reflection on
  a slow machine.
- After changing how the room looks, redo `still.webp`, `still-tall.webp` and `share.jpg` from the
  canvas, and raise the `?v=` on all three in `index.html`. Browsers keep pictures for seven days, so
  without it returning visitors see the old room behind the new one. In the console, `dgtlStore.step(3)` runs three seconds at once and `dgtlStore.show(4)` puts the
  fifth app on the middle monitor.

## The arcade promo

The home page's `#arcade` section promotes the DGTL Arcade (`https://dgtl.pics/`). Its three games,
genres, taglines and credits are copied from `https://dgtl.pics/arcade/library.json`, so check that
file when a cartridge is added or changed. `assets/arcade/<id>.webp` are the cartridge stickers,
drawn by the arcade's own `print.js` and saved here so nothing is hotlinked. Each links to
`https://dgtl.pics/#<id>`, which opens the arcade on that game.

## The box

The markup is in the header of `assets/suite.css`. The front is HTML (band, cover illustration,
title, tagline, gold foot), so type is always Manrope; the cover illustration is the one thing
that differs per app.

`assets/boxes/<slug>.svg`: `viewBox="0 0 600 560"`, **no text**, drawn only in black, white,
greys and gold `#F0CF50` (hex literals are fine inside an SVG file, since it cannot read CSS
variables). One clear motif that says what the app does. It is shown cropped with
`object-fit: cover`, so keep the subject away from the edges.

**One exception: Oction Studio.** Its box wears Oction Studio's own identity, not DGTL's: ink,
Signal teal `#00C2A8` and the Oction Agency mark (`assets/boxes/oction-mark.svg`), with DGTL on
it only as the maker ("Developed by DGTL", "By DGTL" on the spine). Add `is-oction` to the
`.vbox` and a `.vbox-maker` line in the body; both are in `suite.css`. It is a self-hosted
product sold by inquiry, so its page has an inquiry form where the others have a download
section, the download page names it in one line, and it is not in `releases/suite.json`.

## Page skeleton for `apps/<slug>/index.html`

```html
<body data-root="../../">
<a class="skip-link" href="#main">Skip to content</a>
<header class="nav"> … brand links to ../../index.html, product label is "Software" …
  nav links: Suite (../../index.html#suite) · this page's sections · Download (../../download/)
  nav-actions: btn-primary btn-sm "Get <App>" → ../../download/#<slug>
</header>
<div class="mobile-menu" id="mobile-menu"> … same links as .m-link … </div>
<main id="main">
  <section class="app-hero atmos"> .wrap > .app-hero-grid
      left:  eyebrow "Vol. NN · <category>", h1.h-display, p.lead, .cta-row, p.fineprint
      right: .box-stage > span.vbox.is-static.is-hero (the box, not a link)
  </section>
  … sections in dgtl.mov's vocabulary: .section, .section-head, .grid, .card, .feature-card,
    .flow-step, .frame/.appshot mock of the real window, .faq-item accordions …
  <section id="download"> release facts (.relfacts, data-suite-field) and
      <div data-suite-download="<slug>"></div> </section>
  <section> "More from the suite": .suite-strip of the other seven boxes as links </section>
</main>
<footer class="footer"> … </footer>
<script src="../../assets/site.js"></script>
<script src="../../assets/suite.js"></script>
```

Copy the nav, mobile menu and footer structure from `index.html` once it exists, or from
dgtl.mov's `site/index.html`, and change only the links.

## Updating releases

```bash
python3 sites/dgtl-suite/tools/refresh-releases.py
```

It reads each app's checkout for version, commit and date, and any built DMG for its size and
SHA-256. Until a DMG has a `url` the page offers "Request this build" instead of a download.

## Hosting a DMG

DMGs are served from the VPS at `downloads.dgtl.mov`, by the nginx publish host
(`deploy/publish-host`), at `<slug>/<version>/<filename>`. A path is never overwritten: a new
build is a new version.

One-time setup:

1. DNS: an A record `downloads.dgtl.mov` → `37.27.198.189`.
2. On the VPS: `mkdir -p /opt/dgtl-publish/site/downloads`, pull this repo, and rebuild the
   container (`cd deploy/publish-host && docker compose up -d --build`).
3. This Mac needs SSH access to the VPS. `publish-dmg.py --host` changes the SSH target.

Each release:

```bash
python3 sites/dgtl-suite/tools/refresh-releases.py
```

```bash
python3 sites/dgtl-suite/tools/publish-dmg.py
```

```bash
python3 sites/dgtl-suite/tools/publish-dmg.py --upload
```

The second command prints the plan and changes nothing. The third rsyncs each DMG to the VPS, downloads it
back from the public address, compares the SHA-256, and only then writes the `url` into
`suite.json`. Commit the manifest and deploy the site to switch the buttons on.

## Deploying

The site is live at `https://dgtlai.io` on the Hostinger Business plan. A merge to `main` that
touches `sites/` runs `deploy-sites.yml`, which splits this folder into the
`deploy/site-dgtl-suite` branch. Hostinger's Git auto-deployment for `dgtlai.io` pulls that
branch on every push, so a merge is a deploy. There is nothing to run by hand.

The branch carries every file in this folder. `.htaccess` answers 404 for `tools/`, `README.md`
and dotfiles, so add a rule there before adding another file that is not a page.
