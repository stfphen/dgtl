import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getTenantClaimingHost } from "../../lib/store.js";
import { parseAppIcon } from "../../lib/branding/appIcon.js";

// The manifest an UNCLAIMED app host gets — dgtl.chat, dgtlmag.com, the bare
// VPS hostname, local dev. These hosts are the operating system, not a funnel,
// so installing one to a home screen should install the Gateway.
//
// This is why the lookup below is getTenantClaimingHost and not
// getTenantForHost: the latter falls back to the default tenant for ANY host,
// which is correct for rendering a funnel but meant every app host advertised
// itself as "Content Day". Explicit-claim-only resolution is the same rule
// app/page.jsx already applies. Tenant-claimed hosts are unaffected — for them
// both functions return the same tenant.
const GATEWAY_MANIFEST = {
  name: "DGTL Gateway",
  // Short name per the brand kit: the wordmark, not an invented abbreviation.
  // Four capitals stay legible under a home-screen icon at any density.
  short_name: "DGTL",
  description: "Every DGTL operating surface, app and domain from one place.",
  start_url: "/gateway",
  scope: "/",
  display: "standalone",
  orientation: "any",
  background_color: "#000000",
  // Black, not gold: the theme colour paints the status bar and the task
  // switcher card, and the brand's ground is black. Gold is an accent.
  theme_color: "#000000",
  icons: [
    { src: "/assets/brand/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/assets/brand/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/assets/brand/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/assets/brand/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
  ],
  shortcuts: [
    { name: "HOME", short_name: "Home", url: "/home" },
    { name: "DGTL.chat", short_name: "Chat", url: "/chat" }
  ]
};

// GET /manifest.webmanifest — a per-tenant PWA manifest resolved from the host,
// falling back to the DGTL Gateway manifest on the app hosts.
// Drives the Android/Chrome "Add to Home Screen" name, theme color, and icon.
// (iOS uses the apple-touch-icon <link> instead — see app/layout.jsx.)
export async function GET() {
  let tenant = null;
  try {
    const headerList = await headers();
    const host = headerList.get("x-forwarded-host") || headerList.get("host") || "";
    tenant = await getTenantClaimingHost(host);
  } catch {
    tenant = null;
  }

  if (!tenant) {
    return NextResponse.json(GATEWAY_MANIFEST, {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=300, must-revalidate"
      }
    });
  }

  const brand = tenant?.brand || {};
  const name = brand.name || "Content Day";
  const themeColor = brand.primaryColor || "#000000";
  const hasCustomIcon = parseAppIcon(brand.appIcon).kind !== "none";

  // When the tenant supplies a PNG we advertise the standard install sizes,
  // all served by the single /branding/icon route. Otherwise fall back to the
  // bundled DGTL house icon set (real PNGs, incl. a maskable variant) so the
  // manifest is always valid and Android/Chrome installs get a proper icon.
  const icons = hasCustomIcon
    ? [
        { src: "/branding/icon", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/branding/icon", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/branding/icon", sizes: "512x512", type: "image/png", purpose: "maskable" }
      ]
    : [
        { src: "/assets/brand/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/assets/brand/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/assets/brand/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
      ];

  const manifest = {
    name,
    short_name: (brand.logoText || name).slice(0, 24),
    description: brand.tagline || "",
    start_url: "/",
    display: "standalone",
    background_color: brand.backgroundColor || "#000000",
    theme_color: themeColor,
    icons
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=300, must-revalidate"
    }
  });
}
