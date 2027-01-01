import { notFound } from "next/navigation";
import { providerOffered } from "../../../lib/connections/flow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mock network sign-in" };

const ACCOUNTS = [
  ["ava-stone", "ava-stone: a healthy account"],
  ["marcus-lee", "marcus-lee: a second healthy account"],
  ["expired-demo", "expired-demo: connects, then its sign-in is refused"],
  ["down-demo", "down-demo: connects, then the network is down"]
];

// Stands in for a real network's own sign-in page, so the whole flow can be
// walked without one. It exists only where the mock provider is offered
// (development, tests, or CONNECTIONS_MOCK_PROVIDER=true) and is a 404 anywhere else.
export default async function MockSignInPage({ searchParams }) {
  if (!providerOffered("mock")) notFound();
  const state = String((await searchParams)?.state || "");
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(state)) notFound();

  return (
    <main className="cn">
      <span className="cn-demo">Test network</span>
      <h1>Mock network sign-in</h1>
      <p className="cn-lede">This page stands in for a real network&apos;s sign-in. Nothing here is a real account and no data leaves this server.</p>
      <form className="cn-form" method="get" action="/api/connect/callback">
        <input type="hidden" name="state" value={state} />
        <label className="cn-field">
          Sign in as
          <select name="code" defaultValue="mockcode.ava-stone">
            {ACCOUNTS.map(([id, label]) => <option key={id} value={`mockcode.${id}`}>{label}</option>)}
          </select>
        </label>
        <button className="cn-btn is-primary" type="submit">Allow</button>
      </form>
      <form className="cn-form" method="get" action="/api/connect/callback">
        <input type="hidden" name="state" value={state} />
        <input type="hidden" name="error" value="access_denied" />
        <button className="cn-btn" type="submit">Cancel</button>
      </form>
    </main>
  );
}
