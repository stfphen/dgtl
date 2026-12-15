// The Mac app's side of opening files with Sample Forge: what Info.plist declares, and the
// names the window and the page use to hand a file over. Text checks: the window itself is
// Swift, built and tried by hand (npm run build:app), so these keep the two halves in step.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { sniffAudio } from "../lib/library.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(ROOT, file), "utf8");

test("Info.plist offers Sample Forge for the audio the server reads, never as the default app", async () => {
  const fragment = await read("native/document-types.xml");
  assert.match(fragment, /<key>CFBundleDocumentTypes<\/key>/);
  assert.match(fragment, /<key>CFBundleTypeRole<\/key><string>Viewer<\/string>/);
  assert.match(fragment, /<key>LSHandlerRank<\/key><string>Alternate<\/string>/, "Alternate: listed under Open With, never the owner's default player");
  assert.doesNotMatch(fragment, /<string>(Owner|Default)<\/string>/);
  for (const comment of fragment.match(/<!--[\s\S]*?-->/g) || []) {
    assert.ok(!comment.slice(4, -3).includes("--"), "no -- inside an XML comment: it would break Info.plist");
  }

  const declared = [...fragment.matchAll(/<string>([a-z0-9.-]+)<\/string>/gi)].map((m) => m[1]);
  // One file of each kind sniffAudio accepts, by the UTI macOS gives its extension.
  const kinds = {
    "com.microsoft.waveform-audio": [..."RIFF\0\0\0\0WAVE"],
    "public.aiff-audio": [..."FORM\0\0\0\0AIFF"],
    "public.aifc-audio": [..."FORM\0\0\0\0AIFC"],
    "org.xiph.flac": [..."fLaC\0\0\0\0\0\0\0\0"],
    "com.apple.coreaudio-format": [..."caff\0\0\0\0\0\0\0\0"],
    "com.apple.m4a-audio": [..."\0\0\0\0ftypM4A "],
    "public.mp3": [..."ID3\0\0\0\0\0\0\0\0\0"],
    "public.aac-audio": [0xff, 0xf1, ...Array(10).fill(0)]
  };
  for (const [uti, head] of Object.entries(kinds)) {
    const bytes = new Uint8Array(head.map((c) => (typeof c === "number" ? c : c.charCodeAt(0))));
    assert.ok(sniffAudio(bytes), `the server reads ${uti}`);
    assert.ok(declared.includes(uti), `Info.plist declares ${uti}`);
  }

  for (const script of ["native/build-app.sh", "native/build-dmg.sh"]) {
    const text = await read(script);
    assert.match(text, /DOC_TYPES="\$\(cat native\/document-types\.xml\)"/, `${script} reads the shared document types`);
    assert.match(text, /^\$DOC_TYPES$/m, `${script} writes them into Info.plist`);
  }
});

test("the window and the page agree on how an opened file is handed over", async () => {
  const swift = await read("native/SampleForgeApp.swift");
  const page = await read("ui/Forge.jsx");

  assert.match(swift, /func application\(_ application: NSApplication, open urls: \[URL\]\)/);
  assert.match(swift, /userContentController\.add\(self, name: "sampleForge"\)/);
  assert.match(page, /window\.webkit\?\.messageHandlers\?\.sampleForge/);
  assert.match(page, /bridge\.postMessage\("ready"\)/);
  assert.match(swift, /message\.body as\? String == "ready"/);
  assert.match(swift, /window\.sampleForgeHandedOver\?\.\(files\)/);
  assert.match(page, /window\.sampleForgeHandedOver = async \(files\)/);

  // It goes through the page's own endpoint and cookie: no path-taking route, no new door.
  assert.match(swift, /appendingPathComponent\("api\/references"\)/);
  assert.match(swift, /"sf_session_\\\(self\.port\)"/);
  assert.match(swift, /httpShouldHandleCookies = false/);
  assert.doesNotMatch(swift, /setValue\([^)]*forHTTPHeaderField: "Origin"\)/);
  const server = await read("server/server.mjs");
  assert.doesNotMatch(server, /x-path|req\.headers\["x-file-path"\]|searchParams\.get\("path"\)/i);
});
