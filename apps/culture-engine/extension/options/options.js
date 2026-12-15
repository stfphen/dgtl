// Culture Engine Capture — settings: pair with the app, set the port.

import { parsePairing, validPort } from "../lib/pairing.js";
import { getSettings, saveSettings } from "../lib/settings.js";

const $ = (id) => document.getElementById(id);

function notice(tone, text) {
  $("notice").hidden = !text;
  $("notice").dataset.tone = tone || "info";
  $("notice").textContent = text || "";
}

async function check() {
  const settings = await getSettings();
  $("port").value = settings.port;
  if (!settings.token) {
    $("dot").dataset.state = "off";
    $("state").textContent = "Not paired yet.";
    return;
  }
  $("dot").dataset.state = "wait";
  $("state").textContent = `Checking port ${settings.port}…`;
  const answer = await chrome.runtime.sendMessage({ type: "ce:desks" });
  if (answer?.ok) {
    const desks = `${answer.desks.length} desk${answer.desks.length === 1 ? "" : "s"} on: ${answer.desks.map((d) => d.name).join(", ") || "none"}`;
    if (answer.testCopy === true) {
      // A copy with its own data (npm run dev): sends work, but never reach the everyday app.
      $("dot").dataset.state = "test";
      $("state").textContent = `Paired with a test copy on port ${settings.port} · ${desks}.`;
      notice("warning", "What you send goes to the test copy's own database and won't show in the Culture Engine app. To send to your real desks, paste a code from the app's Settings > Browser extension.");
    } else {
      $("dot").dataset.state = "on";
      $("state").textContent = `Paired with the app on port ${settings.port} · ${desks}.`;
    }
  } else {
    $("dot").dataset.state = "off";
    $("state").textContent = answer?.error || "Could not reach the app.";
  }
}

$("pairForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pairing = parsePairing($("code").value);
  if (!pairing) return notice("error", "That isn't a pairing code. It starts with ce1- and comes from Culture Engine > Settings > Browser extension.");
  await saveSettings({ token: pairing.token, ...(pairing.port ? { port: pairing.port } : {}) });
  $("code").value = "";
  notice();
  await check();
  if ($("dot").dataset.state === "on") notice("success", "Paired. Use the toolbar button on any page.");
});

$("portForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const port = validPort($("port").value);
  if (!port) return notice("error", "A port is a number from 1024 to 65535.");
  await saveSettings({ port });
  notice();
  await check();
});

$("forget").addEventListener("click", async () => {
  await saveSettings({ token: "" });
  notice("info", "Forgotten. Paste a pairing code to send again.");
  await check();
});

check();
