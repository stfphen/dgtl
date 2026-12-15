// Culture Engine — pairing the browser extension (Settings > Browser extension).
//
// The extension (extension/ in this folder) sends what you capture in Chrome to
// a desk's feed. It pairs once with a code made here: the port and a token that
// opens the capture routes only (lib/capture.js). The code is shown in this
// window only; the MCP token and the extension itself cannot read it.

import { useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { api } from "./api.js";

export function CaptureSettings({ setNotice }) {
  const [pairing, setPairing] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load(method = "GET") {
    if (method === "POST" && !window.confirm("Make a new pairing code? The extension stops sending until you paste the new one.")) return;
    setBusy(true);
    try {
      setPairing(await api("/api/capture/pairing", method === "POST" ? { method, body: "{}" } : {}));
      if (method === "POST") setNotice({ tone: "success", text: "New pairing code made. Paste it into the extension's settings." });
    } catch (error) {
      setNotice({ tone: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(pairing.code);
      setNotice({ tone: "success", text: "Pairing code copied." });
    } catch {
      setNotice({ tone: "info", text: "Select the code and press ⌘C." });
    }
  }

  return (
    <section className="core-card">
      <header className="core-card__header">
        <div>
          <h2>Browser extension</h2>
          <p>Capture a story, a post, a Reddit thread, a section of a page or an image in Chrome and send it to a desk's feed. It is scored and packaged like a pasted link.</p>
        </div>
      </header>
      <div className="core-card__body culture-stack">
        <ol className="culture-steps">
          <li>In Chrome, open <code>chrome://extensions</code> and switch on <strong>Developer mode</strong>.</li>
          <li>Choose <strong>Load unpacked</strong> and pick the <code>extension</code> folder{pairing ? <> at <code className="culture-path">{pairing.folder}</code></> : " in the app's folder"}.</li>
          <li>Open the extension, paste the pairing code, and pick a desk.</li>
        </ol>
        {pairing?.testCopy ? (
          <ul className="culture-notes is-warning">
            <li>
              This is a test copy: its data is in <code className="culture-path">{pairing.dataDir}</code>, not the everyday app's.
              A browser paired with this code sends its captures here, and they never show in the Culture Engine app. The extension says so while it is paired here.
            </li>
          </ul>
        ) : null}
        {pairing ? (
          <div className="core-form">
            <label>
              Pairing code <span className="culture-dim">(works until you make a new one; keep it to yourself)</span>
              <input readOnly value={pairing.code} onFocus={(e) => e.target.select()} spellCheck={false} className="culture-code" />
            </label>
            <div className="core-actions">
              <button type="button" className="core-button is-primary" onClick={copy}><Copy size={15} /> Copy code</button>
              <button type="button" className="core-button is-ghost" disabled={busy} onClick={() => load("POST")}><RefreshCw size={15} /> New code</button>
            </div>
          </div>
        ) : (
          <div className="core-actions">
            <button type="button" className="core-button" disabled={busy} onClick={() => load()}>Show pairing code</button>
            <span className="culture-dim">The code opens sending to a desk only: never Review, export or Chat.</span>
          </div>
        )}
      </div>
    </section>
  );
}
