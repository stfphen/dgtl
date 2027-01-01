import { notFound } from "next/navigation";
import DgtlWordmark from "../../../../components/brand/DgtlWordmark";
import { CAPABILITIES } from "../../../../lib/connections/capabilities";
import { getProvider } from "../../../../lib/connections/providers";
import { connectionsDatabaseAvailable, getConnectionByManageToken, tenantDisplayName } from "../../../../lib/connections/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NOTICES = {
  connected: ["success", "You're connected. Save this page's address: it is the only way back here, and the way to disconnect."],
  disconnected: ["success", "Disconnected. The saved sign-in and everything read from your account have been deleted."],
  confirm: ["warning", "Tick the box to confirm, then disconnect."],
  slow: ["warning", "Too many tries in a short time. Wait a minute and try again."],
  unavailable: ["error", "This is not available right now. Please try again later."]
};

const day = (value) => (value ? new Date(value).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "Not yet");

export default async function ConnectManagePage({ params, searchParams }) {
  const { token } = await params;
  const query = await searchParams;
  if (!connectionsDatabaseAvailable()) notFound();
  const found = await getConnectionByManageToken(token);
  if (!found) notFound();

  const { connection, creatorName, grants } = found;
  const tenantName = (await tenantDisplayName(connection.tenantId)) || "This company";
  const provider = getProvider(connection.provider);
  const notice = NOTICES[String(query?.notice || "")];
  const live = connection.status !== "revoked";

  return (
    <main className="cn">
      <DgtlWordmark className="cn-wordmark" title={tenantName} />
      <h1>{live ? "Your connected account" : "This account is disconnected"}</h1>
      <p className="cn-lede">
        {live
          ? `${creatorName}, this is what ${tenantName} can read. You can end it here at any time.`
          : `${tenantName} can no longer read this account. To connect again, ask for a new invite.`}
      </p>
      {notice ? <p className={`cn-note is-${notice[0]}`} role="status">{notice[1]}</p> : null}

      <section className="cn-card">
        <h2>Account</h2>
        <dl>
          <dt>Network</dt><dd>{provider.name}</dd>
          <dt>Account</dt><dd>@{connection.username || connection.providerAccountId}</dd>
          <dt>Connected</dt><dd>{day(connection.connectedAt)}</dd>
          {live ? <><dt>Last read</dt><dd>{day(connection.lastSyncedAt)}</dd></> : <><dt>Disconnected</dt><dd>{day(connection.revokedAt)}</dd></>}
        </dl>
      </section>

      {live ? (
        <>
          <section className="cn-card cn-yes">
            <h2>{tenantName} can</h2>
            <ul>{grants.map((key) => <li key={key}>{CAPABILITIES[key]}</li>)}</ul>
          </section>
          <form className="cn-form" method="post" action="/api/connect/disconnect">
            <input type="hidden" name="token" value={token} />
            <label className="cn-check">
              <input type="checkbox" name="confirm" value="yes" required />
              <span>Disconnect my account and delete what was read from it.</span>
            </label>
            <button className="cn-btn is-danger" type="submit">Disconnect</button>
          </form>
        </>
      ) : null}
    </main>
  );
}
