// Culture Engine — the app shell. One user on one Mac: every action is allowed
// (the platform's owner/admin gate on approving has no one to gate here).

import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import CultureWorkspace from "./CultureWorkspace.jsx";
import "./dgtl-tokens.css";
import "./core.css";
import "./culture.css";
import "./chat.css";
import "./app.css";

const CAPS = { write: true, approve: true };

function App() {
  const [boot, setBoot] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/desks", { headers: { Accept: "application/json" } })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `The server answered ${response.status}.`);
        setBoot(data);
      })
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="core-shell ce-shell">
      <main className="core-main">
        <div className="core-page culture-page">
          <header className="core-page-header">
            <p className="core-eyebrow">DGTL · Culture Engine</p>
            <h1>Culture</h1>
            <p className="core-page-header__description">
              Research what moved in the desk&apos;s lane, score it for its audience, and turn the best of it into on-brand posts, quote cards and carousels. Nothing posts itself: every graphic waits for you.
            </p>
          </header>
          {error ? <p className="core-notice is-error">{error}</p> : null}
          {boot ? (
            <CultureWorkspace tenants={boot.desks} caps={CAPS} status={{ database: boot.database, aiMode: boot.aiMode }} />
          ) : error ? null : (
            <p className="culture-dim">Opening the desk…</p>
          )}
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
