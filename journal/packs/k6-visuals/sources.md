# Sources — K6 Visuals feature

Researched December 21, 2026. Every claim on `index.html` traces to a line below. The subject's own
site is the primary source; release dates, titles and uploaders were checked against YouTube. No
metric, quote, client, credit or DGTL relationship was invented. No press coverage of K6 Visuals was
found, so none is cited.

## Primary sources (K6 Visuals' own channels)

- **k6visuals.com (home)** — https://k6visuals.com/
  Identity ("Toronto music video director & production company"); the eight-video portfolio with the
  credit role, date and length of each; the Instagram and YouTube links used in `sameAs`. Its own
  JSON-LD declares an Organization / ProfessionalService in Toronto, ON, with the same two profiles.
- **Work index** — https://k6visuals.com/work/
  The eight videos, newest first, and the role label on each: directed (Going Down, Get sum more,
  creepin), shot (SELENA), visuals (BLOODY T, don't need love, Matic), edited (TAKIN DAT RISK).
- **Work page, "Going Down"** — https://k6visuals.com/work/ysn-yellowtape-going-down/
  Release through Streameum Entertainment.
- **About** — https://k6visuals.com/about/
  "Also known as K6"; directs, shoots and edits music videos, visualizers and short-form content for
  independent hip-hop and rap artists in Toronto and the GTA.
- **Services** — https://k6visuals.com/services/
  The one-director model and the page's one direct quote ("One director, from the first listen to
  the final cut."); what is included (concept and written treatment, locations, casting and
  scheduling, directed shoot day with camera and lighting crew, final cut, colour and finishing,
  vertical cutdowns for Reels, TikTok and Shorts); the six process steps; "start at $1,000 CAD";
  the production network (black trucks and SUVs, exotic cars, private homes and mansions, recording
  studios, production studios with built sets and props); shooting locations.
- **FAQ** — https://k6visuals.com/faq/
  Location list (Scarborough, North York, Etobicoke, Mississauga, Brampton); price covers concept
  and treatment, locations, the shoot and the final cut; booking by Instagram DM or treatment form.
- **Contact** — https://k6visuals.com/contact/
  Booking-form budget ranges ($1,000–$2,500, $2,500–$5,000, $5,000–$10,000, $10,000+).
- **K6 Vault** — https://k6visuals.com/vault/
  Planned short-form freestyle series on an office set; 3D set tour marked "Rev A", dated
  22 Oct 2026 and "Not for build"; Season 01 episodes listed as "Filming soon".
- **Instagram @k6_visuals** — https://www.instagram.com/k6_visuals/ (linked from k6visuals.com; `sameAs`)
- **YouTube @K6Visuals** — https://www.youtube.com/@K6Visuals (linked from k6visuals.com; `sameAs`)

## The eight videos (YouTube; title, uploader and publish date checked on each page)

| Video | K6 role per k6visuals.com | Uploaded by | Date | URL |
|---|---|---|---|---|
| Ysn Yellowtape – Going Down | Directed | Streameum Entertainment | 2026-12-03 | https://www.youtube.com/watch?v=5oZapVhbyOI |
| KS2X – Get sum more | Directed | KS2X | 2026-11-21 | https://www.youtube.com/watch?v=1I_T4UlD95o |
| Lay2neat – creepin | Directed | Lay2neat | 2026-10-31 | https://www.youtube.com/watch?v=t4GFafa3bHw |
| Cazz – SELENA | Shot | Cazz | 2026-10-08 | https://www.youtube.com/watch?v=v1FAQTdyut0 |
| KS2X – BLOODY T | Visuals | KS2X | 2026-10-03 | https://www.youtube.com/watch?v=9kKl0ccJio0 |
| YNM Sleez – TAKIN DAT RISK | Edited | YNM Sleez | 2026-09-10 | https://www.youtube.com/watch?v=7mU1lZSjD-M |
| Lay2neat – don't need love | Visuals | Lay2neat | 2026-09-05 | https://www.youtube.com/watch?v=qqbJo07RZc4 |
| Lay2neat – Matic | Visuals | Lay2neat | 2026-05-24 | https://www.youtube.com/watch?v=MzicoolcP6o |

**Independent corroboration of the credit.** Three YouTube descriptions name K6: SELENA ("ShotbyK6",
linking @k6_visuals), TAKIN DAT RISK (links K6's Instagram under "artist & editor") and Matic
("visuals.by@K6Visuals"). The other five descriptions do not mention K6, so those credits rest on
K6 Visuals' own portfolio. The page words every credit as "listed as" for that reason.

## Deliberately omitted (could not verify)

- **Who is behind K6 Visuals.** The site names no founder or director. The page names no person.
- **Follower, subscriber and view counts.** Not read from the platforms, so no audience figure appears.
- **Founding date and history before May 2026.** Not stated anywhere found.
- **Any description of what the videos look like.** The videos were not reviewed shot by shot, so
  the page describes credits, dates and lengths only.
- **The album name on the "Going Down" work page.** Seen only on K6's site; left out.

## DGTL's tie, disclosed on the page

Stated by the DGTL owner on December 26, 2026, who approved this wording for the public: the person behind K6
Visuals was a co-op student at DGTL, and DGTL has been helping him build his portfolio and bringing him into its
network. It is not a claim K6's own site makes.

## Media

All seven images are official YouTube thumbnails (`https://i.ytimg.com/vi/<id>/maxresdefault.jpg`),
hot-linked, not copied into the repo, for videos K6 Visuals credits itself on. Each is attributed in
its alt text and the hero caption. Rights stay with the artists and uploaders; the owner should
confirm they are comfortable with editorial use. "BLOODY T" has no `maxresdefault` image, so it is
referenced in the text only. `og:image` is the "Going Down" thumbnail.

## Post-populate edits (re-apply after any re-run of populate.py)

1. JSON-LD: the template's `Person` node was replaced by an `Organization` / `ProfessionalService`
   node (`@id` …/packs/k6-visuals/#subject) with no `jobTitle` and no DGTL `affiliation`, and the
   Article's `about` was repointed to it. K6 Visuals is a company and names no individual.
2. "More from the Journal": the third card (journal index) was replaced with Dom Vallie. The cards
   are Shane Boyer, A Day With Swae Lee and Dom Vallie.
