# DGTL Artist Sites — Launch Kit

Everything needed to take the offer from "built" to "selling on auto". The sales page is
`index.html`, the onboarding brief is `start.html`, and every price, link and endpoint lives in
`offer.config.json`. After any config change run `python3 build.py`.

## 0. Decisions still open (Stephen)

These are on the live page. Confirm or change them in `offer.config.json` before sending traffic.

| Item | Current value | Where it shows |
|---|---|---|
| Funnel add-on setup fee | `$350` (placeholder) | Pricing, FAQ |
| Funnel add-on monthly | `$49/mo` (placeholder) | Pricing, FAQ |
| Hosting, billed from launch | `$19/mo` (placeholder) | Pricing fine print, FAQ |
| Build time to first preview | `7` business days | Hero, steps, pricing, FAQ, graphics |
| Revision rounds included | `2` | Steps, pricing, FAQ |
| Intake fallback email | `stephen@dgtlgroup.io` | `start.html` when no endpoint is set |

Also confirm the policy lines the page states as fact: the domain is registered in the artist's
name, standard-priced domains only, renewal at registrar rate from year 2, funnel add-on can be
cancelled anytime. The graphics in `media/social/` print the price and the build days, so re-render
them if either changes (section 6).

## 1. Go-live checklist

1. **Stripe products** (Dashboard → Product catalog)
   - `Artist Site`: one-time, $1,000 USD.
   - `Artist Site Funnel — setup`: one-time, setup fee.
   - `Artist Site Funnel — monthly`: recurring monthly.
   - `Artist Site Hosting`: recurring monthly. Billed from launch, so it is **not** on the checkout
     links. Start it per client at launch (send a Stripe subscription link or invoice).
2. **Two Payment Links**
   - *Site*: `Artist Site` only.
   - *Site + Funnel*: `Artist Site` + funnel setup + funnel monthly on the same link.
   - On each link, set **After payment → Don't show confirmation page → Redirect** to:
     - Site: `https://<live-host>/artist-sites/start.html?plan=site&session_id={CHECKOUT_SESSION_ID}`
     - Site + Funnel: `https://<live-host>/artist-sites/start.html?plan=site-funnel&session_id={CHECKOUT_SESSION_ID}`
   - Turn on: collect customer name, phone optional, receipt emails (Settings → Emails).
3. **Paste the links** into `offer.config.json` → `stripe.site` and `stripe.siteFunnel`.
4. **Set the intake endpoint** (`intakeEndpoint`). Any URL that accepts a JSON `POST` and returns
   2xx works: an n8n webhook (`ops/n8n/`), Formspree, or a platform route. Payload shape is in
   section 2. Until it is set, the brief falls back to a prefilled email to `intakeEmail`.
5. `python3 build.py`, then `python3 tools/check-links.py` from the repo root.
6. Upload `index.html` and `start.html` to deploy.dgtl.ltd under the slug `artist-sites`, plus
   `media/og-card.png`. Then set `canonicalUrl` in `pitch.json` and add absolute `og:url` /
   `og:image` to `src/index.tpl` (link previews need an absolute image URL).
7. Run one real test purchase with a 100%-off Stripe coupon and walk the whole path.

**Until steps 1–3 are done the page still works:** every "Start My Site" button opens the brief
first, and the brief ends with "we'll email your secure checkout link". Nothing is broken, it is
just not automatic yet.

## 2. How the automation fits together

```
Sales page ──▶ Stripe Payment Link ──▶ start.html?session_id=… ──▶ intakeEndpoint (JSON POST)
                    │                                                    │
                    └─ checkout.session.completed webhook ──┐            └─ create project + notify team
                                                             ▼
                                              email sequence (section 3)
```

Intake payload:

```json
{
  "source": "artist-sites-intake",
  "plan": "site | site-funnel",
  "paid": true,
  "stripeSessionId": "cs_…",
  "utm": { "utm_source": "…" },
  "submittedAt": "ISO-8601",
  "brief": { "artistName": "…", "email": "…", "domain1": "…", "…": "…" },
  "briefText": "plain-text version, ready to paste into a task or email"
}
```

`paid` comes from the URL, so treat it as a hint and match `stripeSessionId` against Stripe before
starting work. UTM parameters on the sales page URL are carried onto the Stripe link and into the
brief, so every sale traces back to the post that produced it.

Recommended wiring with what is already in the repo: Stripe webhook and intake webhook both land in
n8n; n8n sends email through Resend and opens a Worklog project per sale.

## 3. Email sequences

Trigger names are suggestions. `{{first}}` = contact first name, `{{artist}}` = artist name.

### A. Buyer onboarding (every sale)

**A1 — immediately after payment** · Subject: You're in. One step to start your build.
> Hi {{first}}, your Artist Site is booked. The only thing we need now is your brief: your links,
> accolades, the domain you want and a few visual references. It takes about ten minutes.
> **[Fill in your brief →]**
> The sooner it's in, the sooner your preview lands.

**A2 — 24h, only if no brief** · Subject: Your site is waiting on one thing
> Hi {{first}}, we haven't received your brief yet, so your build hasn't started. Rough notes are
> fine; we write everything up. **[Finish your brief →]** Stuck on something? Reply to this email.

**A3 — 72h, only if no brief** · Subject: Want to do the brief on a call instead?
> Some artists would rather talk it through. Book 15 minutes and we'll fill it in together.
> **[Book a call →]**

**A4 — brief received** · Subject: Brief received. {{artist}} is in build.
> We have everything. Here's what happens next: we confirm your domain, design your site, and send a
> private preview within {{buildDays}} business days. Nothing more needed from you until then.

**A5 — preview ready** · Subject: Your site preview is ready
> Here's your private link: {{previewUrl}}. Look at it on your phone first; that's where most people
> will see it. Reply with changes in one list. You have {{revisionRounds}} rounds included.

**A6 — launch day** · Subject: {{artist}} is live
> {{domain}} is live. Put it in every bio, your EPK and your email signature today. Attached: your
> link preview card. Hosting starts today at {{hostingMonthly}}/mo: **[Set up hosting →]**

**A7 — 14 days after launch** · Subject: Turn your site into a system
> (Site-only buyers.) Your site is getting visits. The email funnel captures them: forms that reply
> instantly, a fan list with a welcome sequence, campaign emails for your next release.
> {{funnelSetup}} setup, {{funnelMonthly}}/mo. **[Add the funnel →]**

**A8 — 11 months after launch** · Subject: Your domain renews next month
> {{domain}} renews on {{date}} at the registrar's standard rate. Nothing to do if your card is
> current.

### B. Abandoned brief-first lead (brief submitted, no payment)

**B1 — immediately** · Subject: Your brief is in. Here's your checkout link.
> Thanks {{first}}. Your build starts the moment checkout is complete. **[Complete checkout →]**

**B2 — 48h** · Subject: Still want the site, {{first}}?
> Your brief is saved. If the timing or the price is the question, reply and tell us. Otherwise:
> **[Complete checkout →]**

### C. The add-on itself (what the artist's funnel sends)

Default flows we set up for funnel clients: instant reply to fan contact, instant reply plus routing
for booking requests, instant reply plus stats one-pager for brand inquiries, a three-email welcome
sequence for new subscribers, and a reusable release-announcement template.

## 4. Distribution strategy

**Positioning in one line:** your whole career on one domain, built in your brand, for $1,000.

**Who to reach first, in order**

1. **Oction roster and Oction service clients.** Warm, already paying for growth, and a site is the
   missing asset in most brand pitches. Offer it inside every Oction onboarding and proposal.
2. **Artists DGTL has already shot or worked with.** Direct message with their own name in the mock.
3. **DGTL Influence creators** who pitch brands without an owned site.
4. **Cold, by signal:** artists with a release in the next 30–60 days, a link-list in bio, and visible
   press or playlist traction. The release date is the urgency.
5. **Managers and small labels**, as a multi-site conversation routed to Book a Call.

**Channels and cadence, first 30 days**

| Week | Instagram / TikTok | Direct | Other |
|---|---|---|---|
| 1 | `feed-04-problem`, then `feed-01-offer`. Stories: `story-01-offer` with link sticker. | 20 warm DMs/day to lists 1–3. | Add to Oction proposals and DGTL site services page. |
| 2 | `feed-02-included` as carousel cover + screen recording of the walkthrough tabs. `story-02-brands`. | 20 cold DMs/day to list 4. | Email the Oction and DGTL lists. |
| 3 | `feed-03-how`. First client build as a before/after reel (their link list vs their site). | Follow-ups to week 1–2 opens. | Influence Journal feature of the first launched artist, linking the offer. |
| 4 | Client launch posts reshared; repost the best performer as a paid boost. | Manager / label outreach. | Clip the build process through the Oction clipping network. |

The strongest asset is a finished client site. Get two launched fast (discount or comp the first two
in exchange for a public launch post and a testimonial), then lead every post with them. The page
currently carries no artist-site testimonial because none exists yet; add one to `src/index.tpl` as
soon as there is a real one.

**Captions**

- *feed-01:* Streams on one app. Videos on another. Press in a folder. Your whole career deserves one
  address. DGTL Artist Sites: a site in your brand, on your domain, $1,000 flat. Link in bio.
- *feed-02:* What $1,000 gets you: a site designed in your identity, your catalogue embedded, every
  accolade indexed, every platform linked, a partnership page that pitches your numbers, and your
  domain for the first year. Link in bio.
- *feed-03:* No discovery calls. Check out, fill in a ten-minute brief, and we build. Preview in
  7 business days. Link in bio.
- *feed-04:* A link list tells people where to click. A site tells them who you are. Link in bio.
- *story-02:* Next time a brand asks for your numbers, send one link.

**DM / email openers**

- *Warm:* "{{first}}, we're building artists a proper site: catalogue, accolades and a partnership
  page on your own domain, in your look. $1,000 flat, live in about a week. Want to see the
  walkthrough?" → link.
- *Cold, release signal:* "Congrats on {{release}}. Quick one: when brands or press look you up, they
  land on a link list. We build artists a 3-page site in their own brand for $1,000, live before your
  next drop. Worth a look?" → link.
- *Manager:* "We're building brand-accurate artist sites at $1,000 each, with a partnership page per
  artist. If you have several on the roster who need one, I can scope them together." → Book a Call.

## 5. Tracked links

Replace `<live>` with the deployed URL. The page forwards these to Stripe and into the brief.

| Placement | Link |
|---|---|
| Instagram bio | `<live>?utm_source=instagram&utm_medium=bio&utm_campaign=artist-sites-launch` |
| Instagram story sticker | `<live>?utm_source=instagram&utm_medium=story&utm_campaign=artist-sites-launch` |
| TikTok bio | `<live>?utm_source=tiktok&utm_medium=bio&utm_campaign=artist-sites-launch` |
| Warm DMs | `<live>?utm_source=dm&utm_medium=warm&utm_campaign=artist-sites-launch` |
| Cold DMs | `<live>?utm_source=dm&utm_medium=cold&utm_campaign=artist-sites-launch` |
| Email to lists | `<live>?utm_source=email&utm_medium=list&utm_campaign=artist-sites-launch` |
| Oction proposals | `<live>?utm_source=oction&utm_medium=proposal&utm_campaign=artist-sites-launch` |
| Influence Journal | `<live>?utm_source=journal&utm_medium=feature&utm_campaign=artist-sites-launch` |
| Paid boost | `<live>?utm_source=instagram&utm_medium=paid&utm_campaign=artist-sites-launch` |

## 6. Social graphics

In `media/social/` (PNG, ready to post):

| File | Size | Use |
|---|---|---|
| `feed-01-offer.png` | 1080×1350 | Launch post |
| `feed-02-included.png` | 1080×1350 | What's included / carousel cover |
| `feed-03-how.png` | 1080×1350 | Process |
| `feed-04-problem.png` | 1080×1350 | Hook post |
| `story-01-offer.png` | 1080×1920 | Story with link sticker |
| `story-02-brands.png` | 1080×1920 | Story, brand-deal angle |
| `og-card.png` | 1200×630 | Link preview (also at `media/og-card.png`) |

`media/social/_source.html` is the editable source for all seven, with Manrope embedded. Open it in
a browser and screenshot each block, or re-render with Playwright, after changing a price or the
build time.
