// DGTL Remix — the app shell. One person on one Mac: no sign-in, one page.

import { createRoot } from "react-dom/client";
import Remix from "./Remix.jsx";
import "./dgtl-tokens.css";
import "./remix.css";

function App() {
  return (
    <div className="core-shell rx-shell">
      <main className="core-main">
        <div className="core-page rx-page">
          <header className="core-page-header rx-header">
            <p className="core-eyebrow">DGTL · Remix</p>
            <h1>DGTL Remix</h1>
            <p className="core-page-header__description">
              Load a song on each deck. Each one is split into vocals, beat, bass and melody. Keep what you want from each, and Generate syncs them to the master's tempo and key, mixes them and masters the result.
            </p>
          </header>
          <Remix />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
