// Sample Forge — the app shell. One person on one Mac: no sign-in, one page.

import { createRoot } from "react-dom/client";
import Forge from "./Forge.jsx";
import "./dgtl-tokens.css";
import "./forge.css";

function App() {
  return (
    <div className="core-shell sf-shell">
      <main className="core-main">
        <div className="core-page sf-page">
          <header className="core-page-header">
            <p className="core-eyebrow">DGTL · Sample Forge</p>
            <h1>Sample Forge</h1>
            <p className="core-page-header__description">
              Load up to three reference tracks and press Generate. Each press cuts, pitches and re-sequences them through a random chain of EQ and effects into a new loopable sample. Keep what sparks something.
            </p>
          </header>
          <Forge />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
