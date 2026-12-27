# Sources — Shane Shaw

Researched December 21, 2026. Every claim on `index.html` traces to a line below. All sources are
DMTV's own pages and channels (primary, but self-published). No independent press coverage of
Shane Shaw was found, and no metric, quote, client or DGTL relationship was invented.

## Who this is

Shane Shaw, A&R / talent scout at DMTV (Toronto) and co-host of A Minute of Music. Not Shane Boyer
(a separate pack), and not the North Carolina country artist of the same name (@shaneshawmusic).

## Primary sources

- **DMTV team page (archived)** — http://web.archive.org/web/20250802205029/https://www.dmtv.ca/ourteam
  Snapshot of August 2, 2025. The live URL (dmtv.ca/ourteam) returned 404 on December 21, 2026.
  Supports: title "A&R/ Talent Scouter & Co-Host of Minute of Music"; the nickname "Mr. One Call";
  began cleaning floors and working behind the bar at Live Nation venues; climbed through networking
  and long work nights; manager of upcoming artists and promoter of nightclubs; known for getting
  talent on stage, in clubs and in studios; prioritises artists and the fan experience; advocate for
  live performance; joined DMTV in early 2024; scouts talent across the city for DMTV alongside Maxim.
  Also: Maxim Bayarsky is founder and CEO of DMTV.
- **DMTV about page** — https://dmtv.ca/about/
  Supports: DMTV is a Toronto-based media and entertainment company; founded by Maxim Bayarsky in
  March 2020; the one direct quote on the page, "With the addition of Shane Shaw, A Minute of Music
  became DMTV's flagship series."; DMTV's channels (instagram.com/dmtv, tiktok.com/@dmtv.22,
  youtube.com/@dmtvpresents).
- **DMTV home page** — https://dmtv.ca/
  Supports: the format (one artist, one minute); submissions ask for name, handle and a track link;
  the team reviews every submission; filmed in one session and released on DMTV's channels; most
  features release within two to three weeks of the shoot; "5M+" series views (DMTV's own figure,
  read December 21, 2026, not audited). The footer carries a DGTL Group (dgtlgroup.io) developer
  credit, which is the basis of the disclosure in the stat footnote.
- **DMTV YouTube channel** — https://www.youtube.com/@dmtvpresents
  Each episode description below reads "Hosted by Maxim Bayarsky & Shane Shaw". Titles, upload
  dates, tracks and genre hashtags read from the video pages on December 21, 2026.
  - A MINUTE OF MUSIC with Shareef — https://www.youtube.com/watch?v=TJf0ypcU6y0 — Jan 2025, unreleased track, #hiphop
  - A MINUTE OF MUSIC with Isaiah Peck — https://www.youtube.com/watch?v=_m_INA0-i1E — Feb 2025, "Day One", #hiphop
  - A MINUTE OF MUSIC with J.D.N — https://www.youtube.com/watch?v=JI_J5UbaskM — Feb 2025, unreleased track, #rnb
  - A MINUTE OF MUSIC with Rock Benjamin — https://www.youtube.com/watch?v=ni40ISUuTUs — Feb 2025, unreleased track, #hiphop
  - A MINUTE OF MUSIC with Lil Grayski — https://www.youtube.com/watch?v=ki_7CVrLR2A — Mar 2025, unreleased, "SOHO" dated 03/14/25, #hiphop

## Media

One photo is stored in this pack: `media/shane-shaw-dmtv.jpg`, the hero, added December 27, 2026 at the
owner's request. It is DMTV's own team photo, from the archived team page above
(`C6DAC5D9-33C2-45B9-AFA2-C2844E1E53FA.JPG` on DMTV's Squarespace). We know who it shows from the page
and nothing else: in the row headed "SHANE SHAW", the text is in the left column and this is the only picture
in the right one. It is cropped to 16:9 and resized, which leaves out a bystander's face. DMTV has not been
asked for permission yet. The template's play button is taken off this hero by hand, because there is no video behind it.

The five gallery tiles hot-link DMTV's official YouTube thumbnails
(`https://i.ytimg.com/vi/<id>/maxresdefault.jpg`) for the episodes above. They show the featured
artist, not Shane Shaw, and each alt text says so. Rights to the photo and the thumbnails stay with DMTV and
the artists.

## Left out because it could not be verified

- Any personal account or site for Shane Shaw (Instagram, TikTok, X). None is linked from DMTV's
  pages, so the page has no "Official links" row and the Person schema has no `sameAs` or `url`.
- Follower counts, episode counts, artists he manages, clubs or events he promotes, his age or
  background beyond DMTV's bio.
- Whether his role, the artist management and the club promotion are still current. The team page
  is a 2025 snapshot and has since been removed from dmtv.ca.
- DMTV's "30K avg / video" and "500K monthly reach" figures (self-reported, not used).
- Any link between Shane Shaw and DGTL, ELiXR or K6 Visuals. None is claimed. (ELiXR appears on the
  same archived DMTV team page as multi-media coordinator; that is not mentioned on this page.)
- The pull quote is DGTL editorial, not Shane Shaw's words.

## Rebuild notes

The page is `populate.py` output plus four edits, because the template assumes a share image and a
verified personal profile and this pack has neither. After re-running populate (it exits 2 on the
three deliberately unfilled tokens), re-apply:

1. Point the `og:image` and `twitter:image` meta tags at
   `https://dgtlinfluence.com/packs/shane-shaw/media/og.jpg` (a words-only share graphic rendered
   from `social/batch-03`; there is still no photograph), keep `twitter:card` as
   `summary_large_image`, and remove the Article `"image"` property.
2. In the Person node, replace `url`, `sameAs` and the DGTL `affiliation` with
   `"worksFor": { "@type": "Organization", "name": "DMTV", "url": "https://dmtv.ca/" }`.
3. Inside the JSON-LD block, turn `&amp;` back into `&`.
4. Swap the Shane Boyer related card for the Sorisa card (`../sorisa/index.html`).
