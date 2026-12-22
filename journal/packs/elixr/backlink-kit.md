# ELiXR — backlink kit and rebuild notes

## The page

- Pack: `journal/packs/elixr/` (hub only, no feature pages yet)
- Published URL: https://dgtlinfluence.com/packs/elixr/
- Primary keyword: **ELiXR**, with **ELiXR Gallery**, **ELiXR artist** and **ELiXR Toronto** as the
  associations. The name is in the title, H1, slug, meta description, first sentence, every image alt
  and the Person schema.

Keep the slug stable once it is live.

## Hand this to ELiXR

**Caption (Instagram, story or link in bio):**
> Featured in the DGTL Influence Journal: the catalogue, the triptych and ELiXR Gallery.
> → https://dgtlinfluence.com/packs/elixr/

**Press / "as seen in" line for elixr.art:**
> ELiXR in the DGTL Influence Journal → https://dgtlinfluence.com/packs/elixr/

**Suggested anchor text for any site linking back:** `ELiXR in the DGTL Influence Journal`

The natural place for the link is the Press page at elixr.art, which already lists ELiXR's coverage.
The feature links out to elixr.art, the shop and ELiXR's profiles, so a link back makes it two-way.

## Links this page gives

- Dofollow, with anchor text "ELiXR's official portfolio": https://elixr.art/
- `rel="me"` identity links: Instagram `@elixr6`, YouTube `@elixr6`, the shop at elixr.gallery
- In the copy: the shop, the artist page, Mixcloud and the CanCulture Magazine article
- Related cards: 5a1ive, Sorisa, A Day With Swae Lee

## Still to wire (outside this pack)

- Register `elixr` in `journal/packs/packs.index.json` and add its `.wcard` to `journal/index.html`.
- `pack.json` uses category `art`, which no other pack uses yet. If the roster's filter chips are built
  from the manifests, that adds an Art chip.
- Add ELiXR to the related cards of 5a1ive and Sorisa where it fits.
- If the ELiXR Gallery acquisition page gets a public address, link it from the second section and the
  "What is ELiXR Gallery?" answer.

## Rebuild notes

`index.html` is `populate.py` output from `media/elixr.fields.json`, plus four hand edits. Repeat them
after any re-populate:

1. **Person schema.** ELiXR is one artist working under a single name, so the node stays `Person`.
   The template's `"affiliation"` to DGTL Group is removed, because nothing verifies that ELiXR is a
   member of DGTL. `sameAs` is extended from the template's three slots to all seven verified profiles
   listed in `sources.md`.
2. **Hero play button removed.** The hero is a still of a painting, not a video.
3. **Related cards.** The three template cards are replaced with 5a1ive, Sorisa and A Day With Swae Lee.
4. Nothing else. Shared CSS and JS still come from `journal/_shared/`.
