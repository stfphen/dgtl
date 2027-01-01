import { redirect } from "next/navigation";
import CreatorSummary from "../../../components/creators/CreatorSummary";
import { CAPABILITIES } from "../../../lib/connections/capabilities";
import { connectionsStatus } from "../../../lib/connections/config";
import { readCreatorSession } from "../../../lib/connections/session";
import { accountTrend, activeGrants, getCreator, getJoinTenant, listConnections, listMedia } from "../../../lib/connections/store";
import { summarize } from "../../../lib/connections/summary";

export const dynamic = "force-dynamic";

const NOTICES = {
  welcome: "You are connected. This is what the team can see.",
  connected: "Connected.",
  disconnected: "Disconnected. That account's posts and numbers have been deleted from here."
};

// A signed-in creator's own page: exactly what the team sees about them, what
// they agreed to, and the way out. It reads by the session's creator id and
// team id only, so one creator can never open another's page.
export default async function CreatorPage({ searchParams }) {
  const session = await readCreatorSession();
  if (!session) redirect("/join?error=signed_out");
  const query = await searchParams;
  const creator = await getCreator({ teamId: session.teamId, creatorId: session.creatorId });
  if (!creator || creator.status !== "active") redirect("/join?error=signed_out");

  const tenant = await getJoinTenant(session.tenantSlug);
  const connections = (await listConnections({ teamId: session.teamId, creatorId: creator.id })).filter((connection) => connection.status !== "revoked");
  const views = await Promise.all(connections.map(async (connection) => {
    const [media, trend, grants] = await Promise.all([
      listMedia({ teamId: session.teamId, connectionId: connection.id, limit: 60 }),
      accountTrend({ teamId: session.teamId, connectionId: connection.id }),
      activeGrants({ teamId: session.teamId, connectionId: connection.id })
    ]);
    return { connection, grants, trend, summary: summarize({ connection, media, trend }) };
  }));

  const linked = new Set(connections.map((connection) => connection.provider));
  const more = connectionsStatus().providers.filter((provider) => !linked.has(provider.key));
  const notice = Object.keys(NOTICES).find((key) => query?.[key]);

  return (
    <main className="cr-page">
      <header className="cr-top">
        <div>
          <p className="cr-eyebrow">{tenant?.name || "Your page"}</p>
          <h1>{creator.name}</h1>
        </div>
        <form method="post" action="/api/connect/signout"><button className="cr-button is-ghost" type="submit">Sign out</button></form>
      </header>

      {notice ? <p className="cr-notice is-success" role="status">{NOTICES[notice]}</p> : null}
      {query?.error ? <p className="cr-notice is-error" role="alert">That did not go through. Try again.</p> : null}

      {views.map(({ connection, grants, trend, summary }) => (
        <section className="cr-card" key={connection.id}>
          <CreatorSummary connection={connection} summary={summary} trend={trend} />
          <div className="cr-agreed">
            <h3>What you agreed to</h3>
            <ul>{grants.map((key) => <li key={key}>{CAPABILITIES[key] || key}</li>)}</ul>
            <form method="post" action="/api/connect/disconnect">
              <input type="hidden" name="connectionId" value={connection.id} />
              <button className="cr-button is-danger" type="submit">Disconnect and delete my data</button>
            </form>
          </div>
        </section>
      ))}

      {!views.length ? <section className="cr-card"><p className="cr-lead">Nothing is connected.</p></section> : null}

      {more.length && tenant ? (
        <section className="cr-card">
          <h2>Add another network</h2>
          <p className="cr-lead">The same terms apply: we read, we never post, and you can disconnect at any time.</p>
          <form className="cr-form" method="post">
            <input type="hidden" name="tenant" value={tenant.slug} />
            <label className="cr-check"><input type="checkbox" name="agree" required /><span>I agree to this.</span></label>
            <div className="cr-providers">
              {more.map((provider) => (
                <button key={provider.key} className="cr-button" type="submit" formAction={`/api/connect/${provider.key}/start`}>Connect {provider.name}</button>
              ))}
            </div>
          </form>
        </section>
      ) : null}
    </main>
  );
}
