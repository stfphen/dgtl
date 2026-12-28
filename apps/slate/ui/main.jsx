// Slate — the app shell. One person on one Mac: no sign-in. Either the list of
// projects or one project's workspace is on screen.

import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useState } from "react";
import "@xyflow/react/dist/base.css";
import "./dgtl-tokens.css";
import "./core.css";
import "./slate.css";
import { api } from "./api.js";
import Podcast from "./Podcast.jsx";
import Projects from "./Projects.jsx";
import Universe from "./Universe.jsx";
import Workspace from "./Workspace.jsx";

const LAST = "slate.project";
const UNIVERSE = "universe"; // not project ids: those start with p_
const PODCAST = "podcast";

function App() {
  const [boot, setBoot] = useState(null);
  const [error, setError] = useState("");
  const [projectId, setProjectId] = useState(() => {
    try {
      return localStorage.getItem(LAST) || null;
    } catch {
      return null;
    }
  });

  const load = useCallback(async () => {
    try {
      setBoot(await api.state());
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const open = useCallback(
    (id) => {
      setProjectId(id);
      try {
        if (id) localStorage.setItem(LAST, id);
        else localStorage.removeItem(LAST);
      } catch {
        // private mode: the app still works, it just opens on the list next time
      }
      if (!id) load();
    },
    [load]
  );

  return (
    <div className="core-shell sl-shell">
      {error ? <p className="core-notice is-error sl-boot-error">{error}</p> : null}
      {!boot ? (
        error ? null : <p className="sl-loading">Opening Slate…</p>
      ) : projectId === UNIVERSE && boot.universe ? (
        <Universe onExit={() => open(null)} />
      ) : projectId === PODCAST && boot.universe ? (
        <Podcast onExit={() => open(null)} />
      ) : projectId && boot.projects.some((p) => p.id === projectId) ? (
        <Workspace key={projectId} projectId={projectId} boot={boot} onExit={() => open(null)} />
      ) : (
        <Projects boot={boot} onOpen={open} onUniverse={() => open(UNIVERSE)} onPodcast={() => open(PODCAST)} onChanged={load} />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
