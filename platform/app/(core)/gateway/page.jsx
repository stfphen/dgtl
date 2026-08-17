import { PageHeader } from "../../../components/core/CoreUi";
import GatewayLauncher from "../../../components/gateway/GatewayLauncher";
import { getCorePageContext } from "../../../lib/core/server";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "DGTL Gateway",
  description: "Every DGTL operating surface, app and domain from one place.",
};

// /gateway — the internal launcher.
//
// It sits in the (core) route group, so it inherits exactly ONE authentication
// boundary: the group layout's getCorePageContext(), which bounces an
// anonymous visitor to /admin/login with a RELATIVE redirect (host-preserving,
// so a dgtl.chat session is never stranded on dgtlmag.com). This page calls the
// same helper again rather than trusting the layout implicitly — the auth
// requirement should be legible in the file that serves the route, and the
// second call is one already-warm session read.
//
// HOME answers "what needs me?". The gateway answers "where is everything?".
// It deliberately renders no metrics: a launcher that grows a dashboard stops
// being fast, and HOME already owns that job.
export default async function GatewayPage() {
  await getCorePageContext();

  return (
    <div className="core-page core-gateway-page">
      <PageHeader
        eyebrow="DGTL"
        title="Gateway"
        description="Every operating surface, app, publishing property and domain in the DGTL stack — one tap from here."
      />
      <GatewayLauncher />
    </div>
  );
}
