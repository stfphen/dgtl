import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import DgtlWordmark from "../../../../components/brand/DgtlWordmark";
import { CAPABILITIES } from "../../../../lib/connections/capabilities";
import { canonicalJoinUrl, connectionsStatus } from "../../../../lib/connections/config";
import { BASE_GRANTS, CONSENT_INTRO, CONSENT_LIMITS } from "../../../../lib/connections/consent";
import { joinPath } from "../../../../lib/connections/http";
import { readCreatorSession } from "../../../../lib/connections/session";
import { cleanSource, connectionsDatabaseAvailable, getJoinTenant } from "../../../../lib/connections/store";

export const dynamic = "force-dynamic";

const ERRORS = {
  consent: "Tick the box to agree before you continue.",
  denied: "You cancelled on the network's page, so nothing was connected.",
  account_taken: "That account is already connected to someone else here. Ask the team to sort it out.",
  network_down: "The network is not answering right now. Try again in a few minutes.",
  rate_limited: "Too many tries in a row. Wait a minute, then try again.",
  unavailable: "Sign-in is not open here yet.",
  signed_out: "You are signed out. Sign in again to see your page.",
  try_again: "That did not go through. Try again."
};

// The one sign-in page. Every point in a funnel links here (add ?from=<where>
// to see which one worked). Signing in with a network is both the account and
// the connection: there is no password and no form to fill in.
export default async function JoinPage({ params, searchParams }) {
  const { slug } = await params;
  const query = await searchParams;
  if (!connectionsDatabaseAvailable()) notFound();
  const tenant = await getJoinTenant(slug);
  if (!tenant) notFound();

  const elsewhere = canonicalJoinUrl((await headers()).get("host"), joinPath(tenant.slug, { from: cleanSource(query?.from) }));
  if (elsewhere) redirect(elsewhere);

  const session = await readCreatorSession();
  if (session?.tenantSlug === tenant.slug && !query?.error && !query?.notice) redirect("/creator");

  const status = connectionsStatus();
  const from = cleanSource(query?.from) || "";
  const error = ERRORS[query?.error];

  return (
    <main className="cr-page cr-page--narrow">
      <header className="cr-brand">
        <span className="cr-brand__name">{tenant.name}</span>
        <span className="cr-brand__tag">Creators</span>
      </header>

      <section className="cr-card">
        <h1>Connect your account</h1>
        <p className="cr-lead">Sign in with the network you post on. That is your whole sign-up: no password, no form.</p>

        {error ? <p className="cr-notice is-error" role="alert">{error}</p> : null}
        {query?.notice === "disconnected" ? <p className="cr-notice is-success" role="status">Disconnected. Your profile, posts and numbers have been deleted from here.</p> : null}

        {status.ready ? (
          <form className="cr-form" method="post">
            <input type="hidden" name="tenant" value={tenant.slug} />
            <input type="hidden" name="from" value={from} />

            <div className="cr-consent">
              <p>{CONSENT_INTRO.replace("{brand}", tenant.name)}</p>
              <ul>
                {BASE_GRANTS.map((key) => <li key={key}>{CAPABILITIES[key]}</li>)}
              </ul>
              <ul className="cr-consent__limits">
                {CONSENT_LIMITS.map((line) => <li key={line}><ShieldCheck size={15} aria-hidden /> {line}</li>)}
              </ul>
            </div>

            <label className="cr-check">
              <input type="checkbox" name="agree" required />
              <span>I agree to this.</span>
            </label>
            <label className="cr-check">
              <input type="checkbox" name="share" />
              <span>Optional: {CAPABILITIES["insights.share"]}</span>
            </label>

            {status.providers.some((provider) => provider.key === "mock") ? (
              <label className="cr-field">
                <span>Test handle (development only)</span>
                <input name="handle" defaultValue="demo-creator" pattern="[A-Za-z0-9_-]{3,40}" />
              </label>
            ) : null}

            <div className="cr-providers">
              {status.providers.map((provider, index) => (
                <button key={provider.key} className={`cr-button${index === 0 ? " is-primary" : ""}`} type="submit" formAction={`/api/connect/${provider.key}/start`}>
                  Continue with {provider.name}
                </button>
              ))}
            </div>
          </form>
        ) : (
          <p className="cr-notice">Sign-in is not open here yet. Check back soon.</p>
        )}
      </section>

      <footer className="cr-foot">
        <span>Powered by</span>
        <DgtlWordmark className="cr-foot__mark" title="DGTL" />
      </footer>
    </main>
  );
}
