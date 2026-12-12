import { normalizeTenantConfig } from "../defaultTenant.js";

// Henley & Partners — a CONCEPT tenant, not a client. Oction prepared a
// social-asset concept for the firm's Sports and Entertainment Advisory Group
// (pitch.oction.dev/henley-partners-social/, version 20261208-004344-8210);
// this module carries that brand kit onto the platform's authority template so
// the look can be refined on a real page. The Culture Engine desk in
// apps/culture-engine/profiles/henley-partners.js is its social counterpart.
//
// Rules this config keeps, and tests/henley-partners-tenant.test.js enforces:
// - Every figure and phrase comes from the concept page, which took them from
//   henleyglobal.com. Nothing is invented: no prices, no testimonials, no
//   answers to client questions (that would be immigration advice), no claims
//   the concept does not make. Where the concept says nothing, the field is
//   empty rather than inherited — normalizeTenantConfig merges shallowly, so a
//   missing field would show Content Day copy under this brand.
// - The page says on its face that it is a concept and that enquiries do not
//   reach Henley & Partners (masthead byline + the disclaimer under the form).
// - It claims no domain and seeds as a draft, and only when named:
//   `npm run seed:tenants -- --only henley-partners`. A draft is NOT private:
//   /t/henley-partners renders any row that exists. Seed it locally, never into
//   production.
// - Type: the concept sets EB Garamond, which the platform does not load. The
//   display stack names it first and falls back to Georgia, the concept's own
//   fallback; loading the face is a recorded refinement, not done here.
const CONCEPT_NOTICE =
  "Concept by Oction. Not affiliated with or endorsed by Henley & Partners.";
const WHO_WE_ADVISE = [
  "Olympians",
  "F1 drivers",
  "Footballers",
  "Golfers",
  "Musicians",
  "Actors",
  "Filmmakers",
  "Digital creators"
];
const ENQUIRY_PACKAGE_ID = "advisory-enquiry";

export const henleyPartnersTenant = normalizeTenantConfig({
  id: "tenant_henley_partners",
  slug: "henley-partners",
  status: "draft",
  domains: [],
  template: "authority",
  defaultPackageId: ENQUIRY_PACKAGE_ID,
  brand: {
    name: "Henley & Partners",
    eyebrow: "Sports and Entertainment Advisory Group",
    logoText: "Henley & Partners",
    tagline: "Global access for global careers.",
    // The concept typesets the name; the official logo comes from the firm.
    logo: "",
    appIcon: "",
    primaryColor: "#405363",
    accentColor: "#16202A"
  },
  media: {
    // The concept uses a fine-line globe in place of photography; no image.
    heroImage: "",
    heroImageId: "",
    heroAlt: ""
  },
  design: {
    direction: "editorial-minimal",
    // Colours read from the concept's palette: slate #405363, deep slate
    // #16202A, silver #C1C5C8, paper #F7F7F7, ink #212529, body #565B61.
    overrides: {
      "--fp-font-display": "'EB Garamond', Garamond, Georgia, 'Times New Roman', serif",
      "--fp-h1-weight": "500",
      "--fp-h2-weight": "500",
      "--fp-h1-tracking": "-0.015em",
      "--fp-eyebrow-color": "#405363",
      "--fp-bg": "#F7F7F7",
      "--fp-surface": "#FFFFFF",
      "--fp-soft": "#EEF0F1",
      "--fp-fg": "#212529",
      "--fp-muted": "#565B61",
      "--fp-border-color": "#C1C5C8",
      "--fp-input-border": "#C1C5C8",
      "--fp-button-dark-bg": "#16202A",
      "--fp-button-dark-fg": "#FFFFFF",
      "--fp-radius": "2px",
      "--fp-radius-button": "2px"
    }
  },
  hero: {
    headline: "Global access for global careers.",
    subheadline:
      "Residence and citizenship advisory for Olympians, F1 drivers, footballers, golfers, musicians, actors, filmmakers and digital creators.",
    primaryCta: "Make an enquiry",
    secondaryCta: "Our process",
    stats: [
      { value: "25+", label: "years leading the sector" },
      { value: "70+", label: "offices worldwide" },
      { value: "30,000+", label: "clients served" },
      { value: "USD 15 bn", label: "foreign direct investment raised" }
    ]
  },
  // The authority template reads `authority.narrative` first; problem, system
  // and output are still filled (from the same sources) so a switch to the
  // funnel template never surfaces default copy.
  authority: {
    byline: CONCEPT_NOTICE,
    pullQuote: "",
    narrative: [
      {
        heading: "Talent, mobility and legacy planning",
        body:
          "The Sports and Entertainment Advisory Group advises Olympians, F1 drivers, footballers, golfers, musicians, actors, filmmakers and digital creators."
      },
      {
        heading: "Strategic citizenship by merit in Europe for global talent",
        body: "Featured pathway: the Portugal Global Talent Programme."
      },
      {
        heading: "The firm in numbers",
        body:
          "25+ years leading the sector. 70+ offices worldwide, including Los Angeles, New York, London and Dubai. 30,000+ clients served. USD 15 bn in foreign direct investment raised."
      }
    ]
  },
  problem: {
    eyebrow: "Who we advise",
    headline: "Talent, mobility and legacy planning",
    points: WHO_WE_ADVISE
  },
  system: {
    eyebrow: "Sports and Entertainment",
    headline: "Global access for global careers.",
    body: "",
    features: []
  },
  process: {
    eyebrow: "Our process",
    headline: "Five steps to residence or citizenship.",
    // Bodies are the concept's five steps verbatim; titles are short labels.
    steps: [
      { title: "Consultation", body: "Private consultation with the advisory group" },
      { title: "Program selection", body: "Tailored program selection and onboarding" },
      { title: "Submission", body: "Full support with documentation and submission" },
      { title: "Acquisition", body: "Acquisition of residence or citizenship" },
      { title: "Ongoing support", body: "Ongoing support for renewals, compliance and family integration" }
    ]
  },
  output: {
    eyebrow: "Featured pathway",
    headline: "Portugal Global Talent Programme",
    body: "",
    tiles: []
  },
  portfolio: {
    eyebrow: "",
    headline: "",
    body: "",
    items: []
  },
  references: {
    eyebrow: "",
    headline: "",
    testimonials: [],
    logos: []
  },
  packageSection: {
    eyebrow: "Next step",
    headline: "Speak to the advisory group.",
    body: ""
  },
  // One lead-capture package: the authority page sells the conversation, and
  // the concept publishes no prices. No Stripe block, no links.
  packages: [
    {
      id: ENQUIRY_PACKAGE_ID,
      name: "Private consultation",
      summary: "Private consultation with the advisory group.",
      price: "",
      priceQualifier: "",
      priceDisplay: "",
      altPrice: "",
      action: "capture",
      paymentLink: "",
      bookingLink: "",
      cta: "Make an enquiry",
      description: "Private consultation with the advisory group.",
      features: []
    }
  ],
  enterprise: {
    eyebrow: "",
    headline: "",
    body: "",
    cta: "",
    packageId: ENQUIRY_PACKAGE_ID
  },
  checkout: {
    eyebrow: "Next step",
    headline: "Speak to the advisory group.",
    body: "Private consultation with the Sports and Entertainment Advisory Group.",
    submitCta: "Make an enquiry",
    disclaimer: `${CONCEPT_NOTICE} Enquiries sent from this page do not reach Henley & Partners.`
  },
  fundingPromo: {
    enabled: false,
    eyebrow: "",
    headline: "",
    body: "",
    cta: "",
    link: ""
  },
  // "Can family members be included?" is in the concept, but its answer is
  // not: it would be immigration advice. No items until the firm supplies them.
  faq: {
    eyebrow: "Asked by clients",
    headline: "Asked by clients",
    items: []
  },
  finalCta: {
    eyebrow: "Next step",
    headline: "Speak to the advisory group.",
    body: "",
    cta: "Make an enquiry"
  },
  mobileCta: {
    primary: "Make an enquiry",
    secondary: "Our process"
  },
  contractorSettings: {
    serviceAreas: [],
    defaultCapacityNotes: ""
  }
});
