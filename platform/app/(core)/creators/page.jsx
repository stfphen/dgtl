import Link from "next/link";
import { DateText, EmptyState, PageHeader, Section } from "../../../components/core/CoreUi";
import { connectionsStatus, joinLink } from "../../../lib/connections/config";
import { getProviderName } from "../../../lib/connections/providers/names";
import { connectionsDatabaseAvailable, listCreators, listJoinTenants } from "../../../lib/connections/store";
import { compact } from "../../../lib/connections/summary";
import { getCorePageContext } from "../../../lib/core/server";
import "../../creator-summary.css";
import "./creators.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Creators" };

const WORDS = { active: "Connected", expired: "Sign in again", error: "Could not read", revoked: "Disconnected" };
const TONES = { active: "success", expired: "warning", error: "error", revoked: "neutral" };

// Every creator who has signed in with a network, per brand, with their
// newest numbers. Read-only: nothing here posts, messages or advertises.
export default async function CreatorsPage({ searchParams }) {
  const { teamId } = await getCorePageContext();
  const params = await searchParams;
  const status = connectionsStatus();
  const hasDb = connectionsDatabaseAvailable();
  const tenants = hasDb ? await listJoinTenants({ teamId }) : [];
  const tenantId = tenants.some((tenant) => tenant.id === params?.tenant) ? params.tenant : null;
  const query = String(params?.q || "").trim().toLowerCase();
  const creators = hasDb ? (await listCreators({ teamId, tenantId })).filter((creator) => {
    if (!query) return true;
    return [creator.name, creator.slug, ...creator.connections.flatMap((connection) => [connection.username, connection.displayName])]
      .some((value) => String(value || "").toLowerCase().includes(query));
  }) : [];
  const tenantName = (id) => tenants.find((tenant) => tenant.id === id)?.name || id;
  const connected = creators.filter((creator) => creator.connections.some((connection) => connection.status === "active")).length;
  const followers = creators.reduce((total, creator) => total + creator.connections.reduce((sum, connection) => sum + (connection.status !== "revoked" && typeof connection.metrics?.followers === "number" ? connection.metrics.followers : 0), 0), 0);

  return (
    <div className="core-page crs-page">
      <PageHeader title="Creators" description="Creators who signed in with a network and agreed to share their posts and numbers. Read-only: nothing here posts, messages or runs ads." />

      {!status.ready ? (
        <p className="core-notice is-warning">Creator sign-in is not open yet. Still to set: {status.missing.join(", ")}.</p>
      ) : null}

      <div className="core-summary">
        <div><strong>{creators.length}</strong><small>Creators</small></div>
        <div><strong>{connected}</strong><small>Connected now</small></div>
        <div><strong>{compact(followers)}</strong><small>Combined followers</small></div>
      </div>

      <Section title="Join links" description="One sign-in page per brand. Link it from anywhere, and add ?from=name to see which link worked.">
        {tenants.length ? (
          <ul className="crs-links">
            {tenants.map((tenant) => (
              <li key={tenant.id}>
                <span>{tenant.name}</span>
                <a href={joinLink(tenant.slug)} target="_blank" rel="noreferrer">{joinLink(tenant.slug).replace(/^https:\/\//, "")}</a>
              </li>
            ))}
          </ul>
        ) : <EmptyState hint="A join page belongs to a tenant saved in the database.">No brands yet.</EmptyState>}
      </Section>

      <form className="core-toolbar" action="/creators" method="get">
        <input className="core-search" name="q" type="search" defaultValue={params?.q || ""} placeholder="Search name or handle" aria-label="Search creators" />
        {tenants.length > 1 ? (
          <select className="core-search crs-select" name="tenant" defaultValue={tenantId || ""} aria-label="Brand">
            <option value="">All brands</option>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
          </select>
        ) : null}
        <button className="core-button" type="submit">Filter</button>
        <span className="core-count">{creators.length}</span>
      </form>

      <div className="core-table-wrap">
        <table className="core-table">
          <thead><tr><th>Creator</th><th>Networks</th><th>Followers</th><th>Brand</th><th>Last read</th></tr></thead>
          <tbody>
            {creators.length ? creators.map((creator) => {
              const live = creator.connections.filter((connection) => connection.status !== "revoked");
              const total = live.reduce((sum, connection) => sum + (typeof connection.metrics?.followers === "number" ? connection.metrics.followers : 0), 0);
              const last = live.map((connection) => connection.lastSyncedAt).filter(Boolean).sort().pop();
              return (
                <tr key={creator.id}>
                  <td><span className="core-table__primary"><Link href={`/creators/${encodeURIComponent(creator.id)}`}>{creator.name}</Link><small>{creator.source ? `From ${creator.source}` : creator.origin === "self" ? "Signed in themself" : "Added by the team"}</small></span></td>
                  <td>
                    <span className="crs-networks">
                      {live.length ? live.map((connection) => (
                        <span key={connection.id} className={`cs-status is-${TONES[connection.status]}`} title={WORDS[connection.status]}>{getProviderName(connection.provider)}{connection.username ? ` @${connection.username}` : ""}</span>
                      )) : "None"}
                    </span>
                  </td>
                  <td className="core-table__num">{live.length ? compact(total) : "—"}</td>
                  <td>{tenantName(creator.tenantId)}</td>
                  <td><DateText value={last} includeTime /></td>
                </tr>
              );
            }) : <tr><td colSpan="5">No creators have signed in yet. Share a join link to start.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
