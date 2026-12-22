# Sources — DMTV studio profile

Every claim on `index.html` traces to a line below. All web sources were read on December 21, 2026.
No stat, quote, client, date or relationship was invented. DMTV is a company, so the page's JSON-LD
describes it as an `Organization`, not a `Person` (see "Rebuild notes").

## Primary sources (DMTV's own channels)

- **dmtv.ca (home)** — https://dmtv.ca/ (also served at https://www.dmtv.ca/)
  - Site title "DMTV — Digital Music Entertainment"; meta description calls it "Toronto's music media
    network, discovering the next generation of artists."
  - "Who Is DMTV?": Toronto-based media and entertainment company built to discover, showcase and
    amplify the current and next generation of artists and creators; original content, music series,
    events and visual storytelling.
  - Founded by Maxim Bayarsky in March 2020 to promote and support the growth of Toronto's music
    industry. "With the addition of Shane Shaw, A Minute of Music became DMTV's flagship series."
  - A Minute of Music: "One minute. One artist. We shoot it. We post it." Submission asks for artist
    name, email, Instagram handle and track link; "The team reviews every submission."
  - Audience figures as displayed: **5M+ series views, 30K avg / video, 500K monthly reach**. These
    are DMTV's own numbers. The page labels them "DMTV-reported" and says DGTL has not audited them.
  - Episode view counts as displayed: @rashmeetkaur 172K, @dc2trill 111K, @sorisa11 56K,
    @1raqbaby 45K.
  - FAQ: submissions flow (book a date, film in one session, release on DMTV's channels with the track
    linked in the comments); Minute of Music submissions reviewed free; artists keep masters and
    publishing, DMTV holds distribution rights to the feature video; shoots run out of Toronto and the
    GTA; brands appear through product placement, episode sponsorship and artist integrations, and
    "every campaign ships with reporting."
  - Prices as listed: Artist Content Package $1K-$5K; Music Video Production $3K+; Brand Product
    Placement $10K+; Label / Artist Rollout Campaign $15K+; Custom Brand Activation $25K+.
  - Footer: "Developed by DGTL" (links https://dgtlgroup.io). This is the only DGTL-DMTV relationship
    the page states.
  - Footer links, used for `sameAs` and the Official links row: Instagram, TikTok, YouTube (below).
- **dmtv.ca/about** — https://www.dmtv.ca/about
  Founded: March 2020. Founder: Maxim Bayarsky. Based in: Toronto, Ontario, Canada. Mission and story
  text as above.
- **dmtv.ca/minute-of-music** — https://www.dmtv.ca/minute-of-music/
  Series description; episodes are pulled from Instagram @dmtv.
- **YouTube @dmtvpresents** — https://www.youtube.com/@dmtvpresents
  Channel name "DMTV"; channel description "Great music deserves great visuals."
- **YouTube: "The DMTV Underground Showcase (Full Concert 4/26/24)"** —
  https://www.youtube.com/watch?v=T_xIf3tkGls
  Title and author (DMTV) from YouTube oEmbed. Description: lineup RYE. 783, Nick Souza, Slayde,
  Lil Esso, Misaa & Kwazii; "Live in Toronto @revivaleventvenue"; "Event Organized & Promoted by Maxim
  Bayarsky"; "Event Hosted by DJ LX"; "Event DJ'd by ELiXR". Uploaded May 4, 2024.
- **YouTube: "Maxim Bayarsky & Lil Esso Talk Business, New Album, DMTV Showcase & The Future of
  Digital Music"** — https://www.youtube.com/watch?v=HrPVuOFeL2Y
  Description names it "Digital Music Pod EP. 1 - Lil Esso". Uploaded October 18, 2023.
- **YouTube: "FRESHYY - WAT U SEE IN ME? (Directed By Maxim Bayarsky)"** —
  https://www.youtube.com/watch?v=Q7dl14tBfVM
  Title and author (DMTV) from YouTube oEmbed. Linked from dmtv.ca's video examples.
- **Instagram @dmtv** — https://www.instagram.com/dmtv/ (linked from dmtv.ca's footer)
- **TikTok @dmtv.22** — https://www.tiktok.com/@dmtv.22 (linked from dmtv.ca's footer)

## Media

No image files are stored in this pack. The hero and three gallery tiles hot-link official YouTube
thumbnails of DMTV's own videos, credited in the caption and alt text:

- https://i.ytimg.com/vi/T_xIf3tkGls/maxresdefault.jpg (hero, gallery tile 1, `og:image`)
- https://i.ytimg.com/vi/HrPVuOFeL2Y/maxresdefault.jpg (gallery tile 2)
- https://i.ytimg.com/vi/Q7dl14tBfVM/maxresdefault.jpg (gallery tile 3)

Rights stay with DMTV. Gallery tiles 4 to 6 keep the template's gradient.

## Repo sources read, and how they were used

- `platform/lib/tenants/dmtv.js`, `platform/lib/tenants/dmtvStudio.js` — background only. Where they
  differ from the live site, the live site won: the repo carries older figures (3M+ / 10K / 110K), a
  $300 Minute of Music price and a $5K music-video price. Its YouTube link `@DMTVyt` is **not** DMTV's
  channel (it resolves to an unrelated Dance Moms fan channel); the real one is `@dmtvpresents`.
- `pitches/dmtv-bose/` — a proposal, not proof of a partnership. Bose is not mentioned on the page.

## Left out because it could not be verified

- **Digital Music Fest** (August 31, 2025, Adelaide Hall, Toronto, organisers Maxim Bayarsky and
  Shane Shaw). Seen only in search-result summaries of two ticket listings that would not load
  (community.admitone.com, accrue.com). No proof the show ran.
- Instagram and TikTok follower counts, and the YouTube subscriber count as a headline stat.
- Whether "@sorisa11" is the same artist as the Journal's Sorisa pack. The page prints the handle as
  DMTV shows it and makes no link between the two.
- Any brand partner or sponsor. DMTV's site names none.
- Shane Shaw's title or role beyond DMTV's own sentence.
- The repo's claim that DMTV "started as a production outfit" and its earlier names.

## Rebuild notes

`index.html` is `populate.py` output from `media/dmtv.fields.json`, plus two hand edits that must be
reapplied after any re-run:

1. JSON-LD: the template's `Person` node was replaced by an `Organization` node
   (`@id` `https://dgtlinfluence.com/packs/dmtv/#dmtv`, with `founder`, `foundingDate`, `address`,
   `sameAs`), and the Article's `about` now points at it. The template's `affiliation` to DGTL Group
   was dropped.
2. "More from the Journal" cards point at `../sorisa/`, `../dom-vallie/` and
   `../../cases/a-day-with-swae-lee.html`.
