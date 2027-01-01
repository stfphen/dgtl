import { manrope } from "../../lib/fonts";
import "../dgtl-tokens.css";
import "../creator-summary.css";
import "./creator.css";

// The creator-facing pages: the join page (/join/<tenant>) and a signed-in
// creator's own page (/creator). Public, but personal: never indexed, never
// cached, and no referrer sent to the networks they link out to.
export const metadata = {
  title: "Connect your account",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer"
};

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#000000" };

export default function CreatorLayout({ children }) {
  return <div className={`${manrope.variable} dgtl-creator cr-root`}>{children}</div>;
}
