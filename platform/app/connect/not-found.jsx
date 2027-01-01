import DgtlWordmark from "../../components/brand/DgtlWordmark";

// One page for every miss: a mistyped link and one that never existed look
// exactly alike, so a guess learns nothing.
export const metadata = { title: "Link not found" };

export default function ConnectNotFound() {
  return (
    <main className="cn">
      <DgtlWordmark className="cn-wordmark" title="DGTL" />
      <h1>We couldn&apos;t find this link.</h1>
      <p className="cn-lede">Check that the whole link was copied. If you were sent a newer one, use that.</p>
    </main>
  );
}
