import DgtlWordmark from "../../../components/brand/DgtlWordmark";

export const metadata = { title: "Something went wrong" };

// Where a sign-in lands when it cannot be matched to an invite: the ten
// minutes ran out, the browser dropped the cookie, or the address was altered.
export default function ConnectProblem() {
  return (
    <main className="cn">
      <DgtlWordmark className="cn-wordmark" title="DGTL" />
      <h1>That didn&apos;t go through.</h1>
      <p className="cn-lede">Nothing was connected. Open your invite link again and start over. It takes about a minute.</p>
    </main>
  );
}
