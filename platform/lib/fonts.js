import localFont from "next/font/local";

// The DGTL brand typeface, shared by every authenticated surface (Core OS, the
// admin shell, login). One instance so the two layouts cannot drift apart.
// Served from assets/fonts/manrope/ like every platform face (see
// app/layout.jsx): no Google Fonts fetch at build time.
//
// preload: true — this face IS the body font wherever this module is imported,
// and both importers are nested layouts that only wrap authenticated routes, so
// the public tenant funnels never pay for the preload. (The root layout keeps
// its own preload:false Manrope instance for the "platform" marketing template,
// which needs the variable on <html> but does not render in Manrope.)
export const manrope = localFont({
  src: [
    { path: "../assets/fonts/manrope/Manrope-400.woff2", weight: "400", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-500.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-600.woff2", weight: "600", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-700.woff2", weight: "700", style: "normal" },
    { path: "../assets/fonts/manrope/Manrope-800.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  variable: "--font-manrope",
  preload: true,
});
