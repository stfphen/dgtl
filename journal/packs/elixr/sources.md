# Sources — ELiXR feature

Every claim on `index.html` traces to a line below. Web sources were read on December 21, 2026.
No stat, quote, client, date or relationship was invented. ELiXR is written without pronouns and
without any detail of legal identity, because ELiXR's own artist page says the anonymity is deliberate.

## Primary sources (ELiXR's own channels)

- **Official shop** — https://www.elixr.gallery/ (the same Big Cartel shop also answers at
  https://elixr6.bigcartel.com/; its product feed is https://elixr6.bigcartel.com/products.json)
  Supports: 44 listings in total; 40 in Paintings, three in Digital-For-Canvas, one in Lifestyle (a
  chain); six listings marked sold out; painting prices from $100 to $11,096 CAD; works dated circa 2019
  (*inside you.*) to circa 2026 (*Revelations 8:1*, *So Now You're Impressed?*); the materials named in
  the listings (mixed media, acrylic, aerosol, oil pastel, gesso, resin, paper, charcoal); "signed and
  titled" on every painting, with an authenticity stamp and certificate of authenticity on most; the
  Boxerman series (three works, 2025, 48 x 48 in); the TAKE MY WEALTH!!! and Graveyard digital series
  (2023); every title, year, medium and size used in the gallery tiles. The shop describes itself as the
  official marketplace for original ELiXR artwork and media.
- **14-36 Gigapascals of Strength listing** — https://elixr6.bigcartel.com/product/14-36-gigapascals-of-strength
  Supports: circa 2025, mixed media on canvas, 144 x 60 in as a set of three 48 x 60 in panels, each
  panel separately titled, $11,096 CAD, and the note recommending buyers contact the artist first.
- **About The Artist** — https://elixr6.bigcartel.com/about-the-artist
  Supports: multidisciplinary artist, creative director and DJ from Toronto; anonymity as a deliberate
  artistic stance; the pointer to the portfolio at elixr.art; the Instagram, TikTok, X, YouTube and
  Spotify links used in `sameAs`.
- **Portfolio home** — https://elixr.art/ — the official website (its own meta description says so).
- **Portfolio: About + Contact** — https://elixr.art/About-Contact
  Supports: links to Instagram `elixr6`, X `elixr96`, YouTube `@elixr6`, Mixcloud `elixr`.
- **Portfolio: Personal Works** — https://elixr.art/Personal-Works
  Supports: DJ mixes on Mixcloud, executive production, rap music, augmented reality work, and the
  "Painter With A Mic" performance art trilogy.
- **Portfolio: Client Work** — https://elixr.art/Client-Work
  Supports: client work in cover art, flyers, and creative direction and design. Carries ELiXR's own
  "520,000+ streams and counting" figure for cover-art projects (the 520K+ stat, labelled self-reported).
  The same page claims "10,000,000+ impressions" for flyers; that figure is not used on the page.
- **Portfolio: Editor's Note** — https://elixr.art/Editor-s-Note
  Supports: ELiXR built the site alone in June 2022.
- **Portfolio: Press** — https://elixr.art/Press
  Supports: the CanCulture interview, and a Shock Radio (UK) "Caffeine & Music" interview dated
  19/10/2024 that the page describes as previewing ELiXR's debut solo art show
  (https://www.mixcloud.com/ShockRadio/caffeine-music-19102024/).

## Press and listings

- **CanCulture Magazine**, Sena Law, June 12, 2023 —
  https://canculturemag.com/music/2023-6-12-dead-egos-vs-the-wrld-in-person-showcase-uplifts-torontos-underground-music-scene/
  Supports: ELiXR was interviewed at the Dead Egos Vs. The WRLD showcase at Supermarket Bar and Variety
  in Kensington Market. Paraphrased only; nothing is quoted.
- **Event listing** — https://www.trip.com/events/breathe-the-multidisciplinary-odyssey-of-elixr-20240918
  Supports: "BREATHE: The Multi-Disciplinary Odyssey of ELiXR", 218 Merton St, November 1, 2024. This
  is an aggregator listing with no description. The page says only that the listing records the event.
  It does not say BREATHE was the debut solo show.

## Verified profiles (`sameAs` and outbound links)

All are linked from ELiXR's own shop or portfolio, and each returned HTTP 200 on December 21, 2026.

- https://elixr.art/ (portfolio; `Person.url` and the gold official-site link)
- https://www.instagram.com/elixr6/
- https://www.youtube.com/@elixr6 (channel description: a Canadian multidisciplinary artist, DJ and
  creative director from Toronto)
- https://www.elixr.gallery/
- https://www.tiktok.com/@96elixr
- https://x.com/elixr96
- https://www.mixcloud.com/elixr/
- https://open.spotify.com/artist/7CJWFEeMWNC0bOy1oFKm64

## DGTL relationship (repo sources)

- `platform/lib/tenants/elixr.js` and `pitches/elixr/index.html` (`pitches/elixr/pitch.json`: client
  "ELiXR Gallery", status "delivered").
  Supports: DGTL built the ELiXR Gallery acquisition page; "Original Artwork for Professional Spaces";
  the buyer list (law firms, medical and dental clinics, real estate offices, boutique hotels, interior
  designers); the three routes (acquire, commission, curate); the private-proposal process; and the split
  of work, where DGTL handles the page, outreach, lead filtering and proposals and ELiXR approves
  availability, pricing and creative direction.
- The page claims nothing beyond that. It does not say ELiXR is in the DGTL Influence network, does not
  claim sales, clients, placements or results, and does not link the acquisition page, because
  `elixr.dgtlmag.com` did not load on December 21, 2026.

## Deliberately left out

- **The acquisition page's price tiers** ($2,500+, $5,000+, $10,000+). They come from a DGTL-written
  demo, and the config says ELiXR approves pricing. The only prices on the page are the public shop's.
- **Paint Up**, the game in `~/Code/paint-up-promo` (credits: developed by Stephen Prokopich, concept
  and co-development by ELiXR). No public URL for it could be found (`paintup.elixr.art` does not
  resolve, and elixr.art does not mention it), and that project's own README marks its posts as not
  approved and not posted.
- **Age.** ELiXR's bio and the 2023 CanCulture piece state one. It changes, and it is not needed.
- **Follower, subscriber and view counts.** None could be read without logging in.
- **"Trusted clients & collectors"** on elixr.art, the names in the "as seen on" line of the chain
  listing, and the music credits on the Press page. Not verified, so not used.
- **Any statement that BREATHE was the debut solo show**, or how it went. No source describes it.
- **The 10,000,000+ flyer impressions** figure. Self-reported, and one self-reported figure is enough.
- **Praise from ELiXR's own bio** (collector demand, growing visibility in Canada and the United
  States). Promotional and unverified.

## Media

Seven images of ELiXR's own paintings, each credited to ELiXR in its alt text and in the hero caption,
and each shown on the public shop listing of the same title:

| File | Work | Shop listing |
|---|---|---|
| `media/gigapascals-triptych.jpg` | 14-36 Gigapascals of Strength | https://elixr6.bigcartel.com/product/14-36-gigapascals-of-strength |
| `media/figuring-it-out.jpg` | Figuring It Out On My Own Timing Seems To Be The Most Palpable Solution | https://www.elixr.gallery/ (Paintings) |
| `media/military-enforcement.jpg` | Military Enforcement | https://www.elixr.gallery/ (Paintings) |
| `media/man-down-the-street.jpg` | I Can't Trust The Man Down The Street | https://www.elixr.gallery/ (Paintings) |
| `media/everything-came-unexpected.jpg` | Everything Came Unexpected, But To Be Fair… It Was Only The Beginning | https://www.elixr.gallery/ (Paintings) |
| `media/circle-of-willis.jpg` | Circle of Willis | https://www.elixr.gallery/ (Paintings) |
| `media/monopoles-boxerman.jpg` | I Create Monopoles For Fun To Play God | https://www.elixr.gallery/ (Paintings) |

The files are JPEG conversions (resized to 1,000 px on the long edge) of the copies of ELiXR's gallery
images already on the owner's Mac in `~/Code/paint-up-promo/game/gallery/`. Nothing was downloaded.
Rights stay with ELiXR. The paintings are collages that include third-party imagery (logos, cartoon
characters, photographs of public figures), so confirm with ELiXR that these seven may run here before
the page goes public. The alt text does not name anyone pictured.
