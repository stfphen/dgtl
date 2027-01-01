import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canonicalJoinUrl } from "../../../lib/connections/config";
import { joinPath } from "../../../lib/connections/http";
import { cleanSource } from "../../../lib/connections/store";
import { getTenantClaimingHost } from "../../../lib/store";

export const dynamic = "force-dynamic";

// /join with no brand in the address. A domain that belongs to one tenant goes
// to that tenant's join page, and CONNECTIONS_DEFAULT_TENANT covers the
// platform's own domain. Otherwise there is nothing to join: say so plainly.
export default async function JoinIndex({ searchParams }) {
  const query = await searchParams;
  const host = (await headers()).get("host") || "";
  const params = { error: String(query?.error || "").replace(/[^a-z_]/g, ""), from: cleanSource(query?.from) };
  const claimed = await getTenantClaimingHost(host).catch(() => null);
  const slug = claimed?.slug || String(process.env.CONNECTIONS_DEFAULT_TENANT || "").trim();
  // "unknown" means the brand in the address does not exist: that one stays here.
  if (slug && query?.error !== "unknown") {
    const path = joinPath(slug, params);
    redirect(canonicalJoinUrl(host, path) || path);
  }
  return (
    <main className="cr-page cr-page--narrow">
      <section className="cr-card">
        <h1>This link is not complete</h1>
        <p className="cr-lead">Ask the team that invited you for their join link. It ends with their name.</p>
      </section>
    </main>
  );
}
