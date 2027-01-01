import { notFound } from "next/navigation";
import DgtlWordmark from "../../../components/brand/DgtlWordmark";
import { consentFor } from "../../../lib/connections/consent";
import { connectStateSecret, providerOffered } from "../../../lib/connections/flow";
import { getProvider } from "../../../lib/connections/providers";
import { connectionsDatabaseAvailable, getInviteByToken, tenantDisplayName } from "../../../lib/connections/store";
import { vaultConfigured } from "../../../lib/connections/vault";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NOTICES = {
  agree: ["warning", "Tick the box to say you agree, then continue."],
  declined: ["info", "You cancelled the sign-in. Nothing was connected."],
  expired: ["info", "That took a little too long. Please read this again and continue."],
  failed: ["error", "The sign-in did not finish. Nothing was connected. Please try again."],
  taken: ["error", "That account is already connected for someone else here. Sign in with your own account, or ask who sent you this link."],
  slow: ["warning", "Too many tries in a short time. Wait a minute and try again."],
  unavailable: ["error", "Connecting is not available right now. Please try again later."]
};

const ENDED = {
  used: ["This link has already been used.", "Your account is connected. To see or disconnect it, use the link you were shown after connecting. If you have lost it, ask for a new invite."],
  expired: ["This link has expired.", "Ask whoever sent it for a new one."],
  revoked: ["This link was cancelled.", "Ask whoever sent it for a new one."]
};

export default async function ConnectInvitePage({ params, searchParams }) {
  const { token } = await params;
  const query = await searchParams;
  if (!connectionsDatabaseAvailable()) notFound();
  const invite = await getInviteByToken(token);
  if (!invite) notFound();

  const tenantName = await tenantDisplayName(invite.tenantId);
  const state = invite.creatorActive ? invite.state : "revoked";
  if (state !== "open") {
    const [title, body] = ENDED[state];
    return (
      <main className="cn">
        <DgtlWordmark className="cn-wordmark" title={tenantName || "DGTL"} />
        <h1>{title}</h1>
        <p className="cn-lede">{body}</p>
      </main>
    );
  }

  const ready = vaultConfigured() && Boolean(connectStateSecret()) && providerOffered(invite.provider);
  const provider = getProvider(invite.provider);
  const consent = consentFor({ tenantName, providerName: provider.name, grants: invite.grants });
  const notice = NOTICES[String(query?.notice || "")] || (ready ? null : NOTICES.unavailable);

  return (
    <main className="cn">
      <DgtlWordmark className="cn-wordmark" title={tenantName || "DGTL"} />
      <h1>Connect your {provider.name} account</h1>
      <p className="cn-lede">
        {invite.creatorName}, {consent.who} is asking to read your account. Here is exactly what that means.
      </p>
      {notice ? <p className={`cn-note is-${notice[0]}`} role="status">{notice[1]}</p> : null}

      <section className="cn-card cn-yes">
        <h2>{consent.who} will be able to</h2>
        <ul>{consent.allowed.map((item) => <li key={item.key}>{item.line}</li>)}</ul>
      </section>
      <section className="cn-card cn-no">
        <h2>It will not</h2>
        <ul>{consent.limits.map((line) => <li key={line}>{line}</li>)}</ul>
      </section>
      <section className="cn-card">
        <h2>You stay in control</h2>
        <p>{consent.rights}</p>
      </section>

      {ready ? (
        <form className="cn-form" method="post" action="/api/connect/start">
          <input type="hidden" name="token" value={token} />
          <label className="cn-check">
            <input type="checkbox" name="agree" value="yes" required />
            <span>I agree to {consent.who} reading my {provider.name} account as described above.</span>
          </label>
          <button className="cn-btn is-primary" type="submit">Continue to {provider.name}</button>
        </form>
      ) : null}
      <p className="cn-small">This link works once and expires on {new Date(invite.expiresAt).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}. Terms version {consent.version}.</p>
    </main>
  );
}
