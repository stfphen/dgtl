BLOCK PLAN — artist-sites (DGTL Artist Sites, with Oction)

Signals: hero_number = $1,000 flat · pain_count = 3 · deliverable_count = 6, need prose ·
has_two_tracks (Site / Site + Funnel) · steps need explanation · case_count = 3 relevant
(Swae Lee, Lil Tjay, The 400 Market) · verifiable_numbers = 4 (DGTL Influence) · strong_quotes = 1 used.

 1. nav
 2. hero.split              (hero_number: $1,000; right panel = artist-site mock + price chip)
 3. marquee.scroll
 4. problem.cards           (3 pains + "small on purpose" callout)
 5. offer.list-detailed     (6 deliverables, each needs a sentence)
 6. centerpiece (custom)    interactive 3-page walkthrough: tabs + brand-look switcher.
                            Shows the product itself; the mock is deliberately not DGTL-styled.
 7. process.numbered-stack  (steps need copy; avoids a rail right after the tabbed centerpiece)
 8. pricing                 centerpiece.dual-track recipe reused as two plan cards with "+" badge
 9. proof.cards-row         (3 cases)
10. stats.band              (the page's single count-up)
11. statement.typewriter
12. testi.single-large      (Filip Žák, verbatim)
13. faq.accordion           (7 questions)
14. cta.banner              (checkout primary, Book a Call secondary)
15. footer

DEVIATIONS FROM THE SKILL, ON PURPOSE
- Primary CTA is "Start My Site →" (checkout), not "Book a Call →". This offer is self-serve by
  brief: a buyer must be able to purchase with no human in the loop. Book a Call stays as the
  secondary CTA.
- Two centerpiece-class sections (walkthrough + pricing). A priced self-serve offer needs both;
  they are separated by the process stack so no two same-motion blocks sit together.
- Footer adds one partner line (Oction) under the logo and "Prices in USD" in the bottom bar.
- Companion page start.html (onboarding brief) uses the brand-kit app/form recipes, not pitch blocks.

SOURCE OF TRUTH: src/*.tpl + offer.config.json → `python3 build.py` → index.html, start.html.
