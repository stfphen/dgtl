// ============================================================================
// DGTL Gateway — the destination registry.
//
// ONE source of truth for every launcher target. The /gateway UI renders from
// this file, so adding an app or a domain is a single config entry, never a
// JSX edit. Nothing here is derived at runtime and nothing here reads env —
// this module is imported by a client component, so a secret placed in it
// would ship to the browser.
//
// STATUS IS A CLAIM, NOT DECORATION. `status` is the *reviewed, static* truth
// for a destination. It is only allowed to say `live` when the property was
// actually fetched and served its intended content. Everything unverified is
// `unknown` — a launcher that lies about what is up is worse than one that
// admits it does not know. lib/gateway/health.js may upgrade an `unknown` at
// runtime from the server; it never downgrades a reviewed value to "offline".
//
// Verification pass: 2026-08-17, one HTTP fetch per external origin.
//   live     dgtlgroup.io · dgtlinfluence.com · pitch.dgtlmag.com · dgtl.mov
//            dgtl.rent · on-homedecor.com · dgtlai.io (301 -> dgtlgroup.io)
//   internal dgtl.chat · dgtlmag.com (both 302 -> /admin/login)
//            deploy.dgtlmag.com · deploy.dgtl.report (token-gated portals)
//   unknown  everything else in this file. Those origins returned nothing
//            distinguishable from a blocked egress, so they are NOT claimed
//            live and NOT declared offline.
// ============================================================================

/** Reviewed truth about a destination. Rendered as a chip; never a green dot we cannot back up. */
export const GATEWAY_STATUSES = ["live", "internal", "staging", "planned", "offline", "unknown"];

/** Which system owns the destination. Drives the filter row and the chip wording. */
export const GATEWAY_ENVIRONMENTS = [
  "core",
  "worklog",
  "publishing",
  "reports",
  "deploy",
  "public",
  "client",
  "infrastructure",
];

/**
 * Groups, in render order. PRIMARY is deliberately tiny so it clears the fold
 * on a phone — the handoff's one hard layout requirement.
 */
export const GATEWAY_CATEGORIES = [
  { id: "primary", label: "Primary", description: "The four surfaces opened every day." },
  { id: "grow", label: "Grow", description: "The commercial graph and everything that fills it." },
  { id: "create", label: "Create", description: "Generation, artifacts, and the pitch pipeline." },
  { id: "operate", label: "Operate", description: "Delivery, queues, exceptions, and platform health." },
  { id: "report", label: "Report", description: "Client-facing reporting and audit hosts." },
  { id: "publish", label: "Publish", description: "The publishing and media properties." },
  { id: "brand", label: "Brand & Web", description: "Public brand and commercial properties." },
  { id: "client", label: "Client Sites", description: "Live client deliverables." },
  { id: "fleet", label: "Domain Fleet", description: "Owned domains without a confirmed deployment." },
  { id: "development", label: "Development", description: "Source and engineering resources." },
];

// Chat quick actions PREFILL the composer and stop. They never send, and they
// therefore never reach the Stage 6 proposal/confirm boundary at all — a
// launcher shortcut must not be able to start something consequential.
// (`/chat?q=` DOES auto-send; that is the command palette's "Ask DGTL" and is
// left exactly as it was. The gateway uses `?prefill=`.)
const chatPrefill = (question) => `/chat?prefill=${encodeURIComponent(question)}`;

export const GATEWAY_QUICK_PROMPTS = [
  { id: "attention", label: "What needs my attention?", href: chatPrefill("What needs my attention?") },
  { id: "opportunities", label: "Show active opportunities.", href: chatPrefill("Show active opportunities.") },
  { id: "due-today", label: "What is due today?", href: chatPrefill("What is due today?") },
  { id: "approvals", label: "What is waiting for approval?", href: chatPrefill("What is waiting for approval?") },
];

/**
 * The registry.
 *
 * href            same-origin path OR absolute https URL. Nothing else.
 * icon            a key into components/gateway/icons.js — a STRING, so this
 *                 module stays pure data and testable outside React.
 * internal        true = an operator surface; false = a public property.
 * priority        sort key inside a category (lower first).
 * openMode        "same-tab" | "new-tab". The launcher forces same-tab on
 *                 phones regardless, so an installed PWA never loses its shell.
 * healthCheck     absolute URL the SERVER may probe, or null. This field IS
 *                 the allowlist — see lib/gateway/health.js. Same-origin paths
 *                 are never probed: the app asking itself if it is up is not
 *                 information.
 */
export const GATEWAY_DESTINATIONS = [
  // ---------------------------------------------------------------- primary
  {
    id: "home",
    name: "HOME",
    description: "The command center — what needs attention, what is due, what is stuck.",
    href: "/home",
    category: "primary",
    icon: "home",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 10,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["command center", "dashboard", "attention", "today"],
  },
  {
    id: "chat",
    name: "DGTL.chat",
    description: "The conversational command layer. It proposes; you confirm.",
    href: "/chat",
    category: "primary",
    icon: "chat",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 20,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["assistant", "ask", "agent", "proposals"],
  },
  {
    id: "worklog",
    name: "Worklog",
    description: "The work-management application itself — projects, tasks, time, delivery.",
    href: "https://office.dgtl.at",
    category: "primary",
    icon: "worklog",
    status: "unknown",
    environment: "worklog",
    internal: true,
    priority: 30,
    openMode: "new-tab",
    healthCheck: "https://office.dgtl.at",
    tags: ["tasks", "time", "projects", "delivery", "office"],
  },
  {
    id: "admin",
    name: "Legacy Admin",
    description:
      "The tabbed admin shell. Pipeline, Funding, Prospecting, Accounts, Outreach, Calls, Tenants and Team are tabs inside it — they hold client state only and have no direct URL, so this opens the shell.",
    href: "/admin",
    category: "primary",
    icon: "admin",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 40,
    openMode: "same-tab",
    healthCheck: null,
    tags: [
      "pipeline",
      "funding",
      "prospecting",
      "accounts",
      "outreach",
      "calls",
      "tenants",
      "team",
      "leads",
      "dialer",
    ],
  },

  // ------------------------------------------------------------------- grow
  {
    id: "companies",
    name: "Companies",
    description: "The company graph — accounts, domains, and their linked delivery.",
    href: "/companies",
    category: "grow",
    icon: "companies",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 10,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["accounts", "crm", "organisations"],
  },
  {
    id: "contacts",
    name: "Contacts",
    description: "People, roles, and how to reach them.",
    href: "/contacts",
    category: "grow",
    icon: "contacts",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 20,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["people", "crm", "decision makers"],
  },
  {
    id: "opportunities",
    name: "Opportunities",
    description: "Open commercial opportunities and their stage.",
    href: "/opportunities",
    category: "grow",
    icon: "opportunities",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 30,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["deals", "pipeline", "revenue", "stage"],
  },
  {
    id: "campaigns",
    name: "Campaigns",
    description: "Outreach campaigns and their sequences.",
    href: "/campaigns",
    category: "grow",
    icon: "campaigns",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 40,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["outreach", "email", "sequences"],
  },
  {
    id: "campaigns-new",
    name: "New Campaign",
    description: "Start a campaign from a saved segment.",
    href: "/campaigns/new",
    category: "grow",
    icon: "campaignNew",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 50,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["create", "campaign", "new"],
  },
  {
    id: "imports",
    name: "Imports",
    description: "Inbound lead and company import runs.",
    href: "/imports",
    category: "grow",
    icon: "imports",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 60,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["csv", "upload", "enrichment", "ingest"],
  },
  {
    id: "imports-new",
    name: "New Import",
    description: "Upload a new list for mapping and enrichment.",
    href: "/imports/new",
    category: "grow",
    icon: "importNew",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 70,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["csv", "upload", "new"],
  },

  // ----------------------------------------------------------------- create
  {
    id: "generation-jobs",
    name: "Generation Jobs",
    description: "Bounded generation runs and their review state.",
    href: "/generation-jobs",
    category: "create",
    icon: "generation",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 10,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["ai", "automation", "jobs", "drafts"],
  },
  {
    id: "artifacts",
    name: "Artifacts",
    description: "Generated client deliverables awaiting review or release.",
    href: "/artifacts",
    category: "create",
    icon: "artifacts",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 20,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["deliverables", "output", "review"],
  },
  {
    id: "pitch-hub",
    name: "Pitch Hub",
    description: "Every deployed pitch and offer page, newest first.",
    href: "https://pitch.dgtlmag.com/",
    category: "create",
    icon: "pitches",
    status: "live",
    environment: "publishing",
    internal: true,
    priority: 30,
    openMode: "new-tab",
    healthCheck: "https://pitch.dgtlmag.com/",
    tags: ["pitch", "proposal", "offer", "sales page", "teaser"],
  },
  {
    id: "pitch-deploy",
    name: "Pitch Deploy",
    description: "Publish a pitch to pitch.dgtlmag.com/<slug>/. Token-gated.",
    href: "https://deploy.dgtlmag.com/",
    category: "create",
    icon: "deploy",
    status: "internal",
    environment: "deploy",
    internal: true,
    priority: 40,
    openMode: "new-tab",
    healthCheck: "https://deploy.dgtlmag.com/",
    tags: ["publish", "upload", "portal", "deploy"],
  },

  // ---------------------------------------------------------------- operate
  {
    id: "worklog-bridge",
    name: "Worklog Bridge",
    description: "The Core side of the Worklog integration — links, digests, handoffs.",
    href: "/operations/worklog",
    category: "operate",
    icon: "bridge",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 10,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["worklog", "integration", "handoff", "delivery"],
  },
  {
    id: "outbox",
    name: "Outbox",
    description: "Queued and sent outbound operations.",
    href: "/operations/outbox",
    category: "operate",
    icon: "outbox",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 20,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["queue", "email", "send", "operations"],
  },
  {
    id: "exceptions",
    name: "Exceptions",
    description: "Failures and blocked operations that need a human.",
    href: "/operations/exceptions",
    category: "operate",
    icon: "exceptions",
    status: "internal",
    environment: "core",
    internal: true,
    priority: 30,
    openMode: "same-tab",
    healthCheck: null,
    tags: ["errors", "failures", "blocked", "operations"],
  },
  {
    id: "core-health",
    name: "Core Health",
    description: "The authenticated platform health endpoint (JSON).",
    href: "/api/core/health",
    category: "operate",
    icon: "health",
    status: "internal",
    environment: "infrastructure",
    internal: true,
    priority: 40,
    openMode: "new-tab",
    healthCheck: null,
    tags: ["status", "release", "uptime", "diagnostics", "json"],
  },

  // ----------------------------------------------------------------- report
  {
    id: "client-reports",
    name: "Client Reports",
    description:
      "Status report host. Individual reports live at dgtl.report/<slug>/ and are private-by-URL — deliberately not listed here.",
    href: "https://dgtl.report/",
    category: "report",
    icon: "reports",
    status: "unknown",
    environment: "reports",
    internal: true,
    priority: 10,
    openMode: "new-tab",
    healthCheck: "https://dgtl.report/",
    tags: ["client", "status", "monthly", "qbr", "retainer"],
  },
  {
    id: "client-audits",
    name: "Client Audits",
    description:
      "Audit host. Individual audits live at audit.dgtl.report/<slug>/ and are private-by-URL.",
    href: "https://audit.dgtl.report/",
    category: "report",
    icon: "audits",
    status: "unknown",
    environment: "reports",
    internal: true,
    priority: 20,
    openMode: "new-tab",
    healthCheck: "https://audit.dgtl.report/",
    tags: ["audit", "diagnosis", "prospect", "leave-behind"],
  },
  {
    id: "report-deploy",
    name: "Report Deploy",
    description: "Publish a status report or an audit to its host. Token-gated.",
    href: "https://deploy.dgtl.report/",
    category: "report",
    icon: "deploy",
    status: "internal",
    environment: "deploy",
    internal: true,
    priority: 30,
    openMode: "new-tab",
    healthCheck: "https://deploy.dgtl.report/",
    tags: ["publish", "portal", "deploy", "report", "audit"],
  },

  // ---------------------------------------------------------------- publish
  {
    id: "influence-journal",
    name: "Influence Journal",
    description: "The creator publication — packs, features, and case studies.",
    href: "https://dgtlinfluence.com",
    category: "publish",
    icon: "journal",
    status: "live",
    environment: "publishing",
    internal: false,
    priority: 10,
    openMode: "new-tab",
    healthCheck: "https://dgtlinfluence.com",
    tags: ["creators", "journal", "seo", "features", "influence"],
  },
  {
    id: "creator-intake",
    name: "Creator Intake",
    description: "The creator join funnel. Cutover to this host is not confirmed — verify before sending traffic.",
    href: "https://join.dgtlinfluence.com",
    category: "publish",
    icon: "intake",
    status: "unknown",
    environment: "publishing",
    internal: false,
    priority: 20,
    openMode: "new-tab",
    healthCheck: "https://join.dgtlinfluence.com",
    tags: ["join", "signup", "creators", "funnel", "intake"],
  },
  {
    id: "dgtl-mov",
    name: "dgtl.mov",
    description: "ClipVault Local — the local-first media archive product site.",
    href: "https://dgtl.mov",
    category: "publish",
    icon: "video",
    status: "live",
    environment: "public",
    internal: false,
    priority: 30,
    openMode: "new-tab",
    healthCheck: "https://dgtl.mov",
    tags: ["video", "clipvault", "media", "archive", "product"],
  },
  {
    id: "dgtl-wiki",
    name: "dgtl.wiki",
    description: "Owned publishing domain. No deployment confirmed.",
    href: "https://dgtl.wiki",
    category: "publish",
    icon: "wiki",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 40,
    openMode: "new-tab",
    healthCheck: "https://dgtl.wiki",
    tags: ["wiki", "docs", "knowledge"],
  },
  {
    id: "dgtl-gallery",
    name: "dgtl.gallery",
    description: "Owned publishing domain. No deployment confirmed.",
    href: "https://dgtl.gallery",
    category: "publish",
    icon: "gallery",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 50,
    openMode: "new-tab",
    healthCheck: "https://dgtl.gallery",
    tags: ["gallery", "portfolio", "shoots"],
  },
  {
    id: "dgtl-pics",
    name: "dgtl.pics",
    description: "Owned publishing domain. No deployment confirmed.",
    href: "https://dgtl.pics",
    category: "publish",
    icon: "pics",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 60,
    openMode: "new-tab",
    healthCheck: "https://dgtl.pics",
    tags: ["photos", "stills", "gallery"],
  },

  // ------------------------------------------------------------ brand & web
  {
    id: "dgtl-group",
    name: "DGTL Group",
    description: "The agency brand hub — services, work, contact.",
    href: "https://dgtlgroup.io",
    category: "brand",
    icon: "brand",
    status: "live",
    environment: "public",
    internal: false,
    priority: 10,
    openMode: "new-tab",
    healthCheck: "https://dgtlgroup.io",
    tags: ["agency", "marketing", "brand", "services", "work"],
  },
  {
    id: "dgtl-rent",
    name: "dgtl.rent",
    description: "The production floor rental site. Live, though parts of it still label their data as demo.",
    href: "https://dgtl.rent",
    category: "brand",
    icon: "rent",
    status: "live",
    environment: "public",
    internal: false,
    priority: 20,
    openMode: "new-tab",
    healthCheck: "https://dgtl.rent",
    tags: ["studio", "rental", "space", "booking", "production floor"],
  },

  // ----------------------------------------------------------- client sites
  {
    id: "on-home-decor",
    name: "ON Home Decor",
    description: "Client site — Toronto interior design studio.",
    href: "https://on-homedecor.com",
    category: "client",
    icon: "clientSite",
    status: "live",
    environment: "client",
    internal: false,
    priority: 10,
    openMode: "new-tab",
    healthCheck: "https://on-homedecor.com",
    tags: ["client", "interior design", "toronto"],
  },
  {
    id: "polishstone",
    name: "Polish Stone",
    description: "Client deliverable in sites/polishstone/. Neither domain served on the last check.",
    href: "https://polishstone.ca",
    category: "client",
    icon: "clientSite",
    status: "unknown",
    environment: "client",
    internal: false,
    priority: 20,
    openMode: "new-tab",
    healthCheck: "https://polishstone.ca",
    tags: ["client", "stone", "countertops"],
  },

  // ----------------------------------------------------------- domain fleet
  {
    id: "dgtlai-io",
    name: "dgtlai.io",
    description: "Redirects to dgtlgroup.io. An alias, not its own property.",
    href: "https://dgtlai.io",
    category: "fleet",
    icon: "alias",
    status: "live",
    environment: "public",
    internal: false,
    priority: 10,
    openMode: "new-tab",
    healthCheck: "https://dgtlai.io",
    tags: ["ai", "alias", "redirect"],
  },
  {
    id: "dgtl-ltd",
    name: "dgtl.ltd",
    description: "Corporate umbrella domain. No deployment confirmed.",
    href: "https://dgtl.ltd",
    category: "fleet",
    icon: "domain",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 20,
    openMode: "new-tab",
    healthCheck: "https://dgtl.ltd",
    tags: ["corporate", "umbrella"],
  },
  {
    id: "dgtl-at",
    name: "dgtl.at",
    description: "Commercial domain. Hosts the Worklog app at office.dgtl.at; the apex did not serve on the last check.",
    href: "https://dgtl.at",
    category: "fleet",
    icon: "domain",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 30,
    openMode: "new-tab",
    healthCheck: "https://dgtl.at",
    tags: ["commercial", "office", "worklog"],
  },
  {
    id: "dgtl-college",
    name: "dgtl.college",
    description: "Commercial domain. No deployment confirmed.",
    href: "https://dgtl.college",
    category: "fleet",
    icon: "domain",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 40,
    openMode: "new-tab",
    healthCheck: "https://dgtl.college",
    tags: ["education", "training", "course"],
  },
  {
    id: "dgtl-neon",
    name: "dgtlneon.com",
    description: "Unrouted domain with a landing page in the repo. Renewal decision pending.",
    href: "https://dgtlneon.com",
    category: "fleet",
    icon: "domain",
    status: "unknown",
    environment: "public",
    internal: false,
    priority: 50,
    openMode: "new-tab",
    healthCheck: "https://dgtlneon.com",
    tags: ["neon", "signage"],
  },

  // ------------------------------------------------------------ development
  {
    id: "github-repo",
    name: "stfphen/dgtl",
    description: "The single source repository for every DGTL surface.",
    href: "https://github.com/stfphen/dgtl",
    category: "development",
    icon: "repo",
    status: "live",
    environment: "infrastructure",
    internal: true,
    priority: 10,
    openMode: "new-tab",
    healthCheck: null,
    tags: ["git", "code", "repo", "source"],
  },
];

/** Same-origin destinations are paths; everything else must be absolute https. */
export const isExternal = (destination) => /^https:\/\//.test(destination.href);

/** Ordered destinations for one category. */
export function destinationsByCategory(categoryId, destinations = GATEWAY_DESTINATIONS) {
  return destinations
    .filter((destination) => destination.category === categoryId)
    .sort((a, b) => a.priority - b.priority);
}

/** Categories that actually have destinations, in render order. */
export function populatedCategories(destinations = GATEWAY_DESTINATIONS) {
  return GATEWAY_CATEGORIES.filter((category) =>
    destinations.some((destination) => destination.category === category.id)
  );
}

/**
 * The ONLY origins the server-side health aggregator is allowed to touch.
 * Derived from the registry so the allowlist cannot drift from what is
 * rendered, and so no code path can ever probe a URL a user supplied.
 */
export function healthCheckAllowlist(destinations = GATEWAY_DESTINATIONS) {
  return Object.freeze(
    Array.from(
      new Set(destinations.map((destination) => destination.healthCheck).filter(Boolean))
    )
  );
}

/** Plain substring search over the fields a person would actually type. */
export function searchDestinations(query, destinations = GATEWAY_DESTINATIONS) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return destinations;
  return destinations.filter((destination) =>
    [destination.name, destination.description, destination.href, destination.environment, ...(destination.tags || [])]
      .join(" ")
      .toLowerCase()
      .includes(needle)
  );
}
