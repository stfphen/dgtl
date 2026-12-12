import localFont from "next/font/local";
import "../styles.css";

// Every face is served from assets/fonts/ (OFL; each folder holds its licence),
// never fetched from Google Fonts at build time. That fetch failed the release
// gate whenever Google answered with a font URL next/font could not parse
// (known issue P-11). Each file is the family's full character set at one
// weight, the weights the Google loader used to request.

// Primary UI / display typeface — Geist: clean, technical-premium, used for both
// body and headings (one calm family, not a separate display face).
const sans = localFont({
  src: [
    { path: "../assets/fonts/geist/Geist-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/geist/Geist-500.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/geist/Geist-600.woff2", weight: "600", style: "normal" },
    { path: "../assets/fonts/geist/Geist-700.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-sans",
});

// Monospace — Geist Mono for data, code, and email-preview blocks. Heavier
// weights (600/700) let large figures (hero stats, prices) read as instrument
// readouts without the browser synthesizing a faux-bold.
const mono = localFont({
  src: [
    { path: "../assets/fonts/geist-mono/GeistMono-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/geist-mono/GeistMono-500.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/geist-mono/GeistMono-600.woff2", weight: "600", style: "normal" },
    { path: "../assets/fonts/geist-mono/GeistMono-700.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-mono",
});

// Design-direction display faces (lib/tenantBuilder/designDirections.js).
// preload: false — the @font-face rules ship, but a family only downloads on
// pages whose direction actually resolves text to its --font-* variable, so
// default-look tenants and the admin pay nothing for these.
const fraunces = localFont({
  src: [
    { path: "../assets/fonts/fraunces/Fraunces-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/fraunces/Fraunces-600.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  variable: "--font-fraunces",
  preload: false,
  adjustFontFallback: "Times New Roman",
});

const grotesk = localFont({
  src: [
    { path: "../assets/fonts/space-grotesk/SpaceGrotesk-500.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/space-grotesk/SpaceGrotesk-700.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-grotesk",
  preload: false,
});

const bricolage = localFont({
  src: [
    { path: "../assets/fonts/bricolage-grotesque/BricolageGrotesque-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/bricolage-grotesque/BricolageGrotesque-700.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-bricolage",
  preload: false,
});

const instrument = localFont({
  src: [
    { path: "../assets/fonts/instrument-serif/InstrumentSerif-400.woff2", weight: "400", style: "normal" },
  ],
  display: "swap",
  variable: "--font-instrument",
  preload: false,
  adjustFontFallback: "Times New Roman",
});

// DGTL brand face (dgtl-brand-kit). Same lazy contract as the display faces
// above: only surfaces that resolve --font-manrope download it — today that's
// the "platform" template (DGTL Growth Platform page); the admin loads its own
// Manrope instance in app/admin/layout.jsx.
const manrope = localFont({
  src: [
    { path: "../assets/fonts/manrope/Manrope-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-500.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-600.woff2", weight: "600", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-700.woff2", weight: "700", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-800.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  variable: "--font-manrope",
  preload: false,
});

// Drives the mobile viewport. viewportFit: "cover" lets the existing
// env(safe-area-inset-*) rules (mobile action bar, bottom padding, admin nav)
// actually resolve around the Dynamic Island / home indicator on modern iPhones.
// Zoom is intentionally left enabled (no maximumScale) for accessibility.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata = {
  title: "Content Day",
  description:
    "A configurable white-label content creation funnel and lead generation dashboard.",
  // Per-tenant PWA manifest (Android/Chrome) resolved by host at request time.
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.svg",
    // iOS home-screen icon: served per-tenant from the host, falling back to
    // the bundled SVG when a tenant hasn't set a custom icon.
    apple: "/branding/icon",
  },
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable} ${fraunces.variable} ${grotesk.variable} ${bricolage.variable} ${instrument.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
