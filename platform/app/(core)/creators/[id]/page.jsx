import { notFound } from "next/navigation";
import CreatorSummary from "../../../../components/creators/CreatorSummary";
import { DateText, DefinitionGrid, EmptyState, PageHeader, Section } from "../../../../components/core/CoreUi";
import { CAPABILITIES, grantsAllow } from "../../../../lib/connections/capabilities";
import { connectionsDatabaseAvailable, accountTrend, getCreator, listConnections, listConsents, listMedia } from "../../../../lib/connections/store";
import { compact, summarize } from "../../../../lib/connections/summary";
import { getCorePageContext } from "../../../../lib/core/server";
import { canApproveCore, canWriteCore } from "../../../../lib/permissions";
import "../../../creator-summary.css";
import "../creators.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Creator" };

const NOTICES = {
  synced: ["is-success", "Read again just now."],
  sync_failed: ["is-warning", "The network would not answer for this account. The reason is shown on the account."],
  disconnected: ["is-success", "Disconnected. The token, posts and numbers for that account are deleted."]
};

// One creator: the creative summary of each connected account, every post
// read, what they agreed to, and the two staff actions.
export default async function CreatorDetailPage({ params, searchParams }) {
  const { session, teamId } = await getCorePageContext();
  const { id } = await params;
  const query = await searchParams;
  if (!connectionsDatabaseAvailable()) notFound();
  const creator = await getCreator({ teamId, creatorId: id });
  if (!creator) notFound();

  const [connections, consents] = await Promise.all([listConnections({ teamId, creatorId: creator.id }), listConsents({ teamId, creatorId: creator.id })]);
  const live = connections.filter((connection) => connection.status !== "revoked");
  const views = await Promise.all(live.map(async (connection) => {
    const [media, trend] = await Promise.all([listMedia({ teamId, connectionId: connection.id, limit: 60 }), accountTrend({ teamId, connectionId: connection.id })]);
    const grants = consents.find((consent) => consent.connectionId === connection.id && !consent.withdrawnAt)?.grants || [];
    return { connection, media, trend, grants, summary: summarize({ connection, media, trend }) };
  }));
  const notice = NOTICES[Object.keys(NOTICES).find((key) => query?.[key])];
  const mayWrite = canWriteCore(session);
  const mayDisconnect = canApproveCore(session);

  return (
    <div className="core-page crs-page">
      <PageHeader title={creator.name} backHref="/creators" backLabel="Creators" description={creator.source ? `Signed in from ${creator.source}.` : creator.origin === "self" ? "Signed in themself." : "Added by the team."} />
      {notice ? <p className={`core-notice ${notice[0]}`}>{notice[1]}</p> : null}

      {views.length ? views.map(({ connection, media, trend, grants, summary }) => (
        <Section key={connection.id} className="crs-account" title="Creative summary" description={grantsAllow(grants, "insights.share") ? "They agreed these numbers can be shown to brands." : "Internal only: they have not agreed to share these numbers with brands."}>
          <CreatorSummary connection={connection} summary={summary} trend={trend} />

          {media.length ? (
            <details className="crs-all">
              <summary>All {media.length} posts read</summary>
              <div className="core-table-wrap">
                <table className="core-table">
                  <thead><tr><th>Post</th><th>Posted</th><th>Views</th><th>Likes</th><th>Comments</th><th>Shares</th></tr></thead>
                  <tbody>
                    {media.map((item) => (
                      <tr key={item.id}>
                        <td><span className="core-table__primary">{item.permalink ? <a href={item.permalink} target="_blank" rel="noreferrer noopener">{item.caption || "Untitled post"}</a> : (item.caption || "Untitled post")}</span></td>
                        <td><DateText value={item.postedAt} /></td>
                        <td className="core-table__num">{compact(item.metrics.views)}</td>
                        <td className="core-table__num">{compact(item.metrics.likes)}</td>
                        <td className="core-table__num">{compact(item.metrics.comments)}</td>
                        <td className="core-table__num">{compact(item.metrics.shares)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}

          {mayWrite ? (
            <form className="core-actions crs-actions" method="post" action={`/api/core/creators/connections/${encodeURIComponent(connection.id)}`}>
              <button className="core-button is-primary" type="submit" name="action" value="sync">Read again now</button>
              {mayDisconnect ? <button className="core-button is-danger" type="submit" name="action" value="disconnect">Disconnect and delete data</button> : null}
            </form>
          ) : null}
        </Section>
      )) : <Section title="Creative summary"><EmptyState hint="They can sign in again from the join link.">No account is connected.</EmptyState></Section>}

      <Section title="Consent record" description="What this creator agreed to, and when. Kept after a disconnect as proof." count={consents.length}>
        {consents.length ? (
          <div className="core-stack">
            {consents.map((consent) => (
              <DefinitionGrid key={consent.id} items={[
                { label: "Agreed", value: <DateText value={consent.grantedAt} includeTime /> },
                { label: "Withdrawn", value: consent.withdrawnAt ? <DateText value={consent.withdrawnAt} includeTime /> : "No" },
                { label: "Wording", value: `Version ${consent.statementVersion}` },
                { label: "What", value: consent.grants.map((key) => CAPABILITIES[key] || key).join(" "), wide: true }
              ]} />
            ))}
          </div>
        ) : <EmptyState>No consent recorded.</EmptyState>}
      </Section>
    </div>
  );
}
