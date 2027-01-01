import { manrope } from "../../lib/fonts";
import "../dgtl-tokens.css";
import "./connect.css";

// The pages a creator uses to connect and disconnect an account. Public, but
// never indexed and never cached: each address is a secret link.
export const metadata = {
  title: "Connect your account",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer"
};

export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function ConnectLayout({ children }) {
  return <div className={`${manrope.variable} dgtl-pass cn-root`}>{children}</div>;
}
