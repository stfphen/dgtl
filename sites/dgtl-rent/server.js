// Minimal static server for the DGTL.rent tile inspector / walkthrough.
// Serves public/ plus a /three/ mount pointing at the installed three.js package
// so the browser can use bare-ish module paths without a bundler.
//
// It also mounts the one dynamic route the site has, POST /api/lead, from the
// same module production uses (serve.js) — so the form you QA at :4173 is the
// form that runs on the VPS. With no mail transport in .env the endpoint still
// records to data/leads.jsonl and reports status "recorded", which is the
// intended local-dev behaviour: tail that file instead of an inbox.
const http = require("http");
const fs = require("fs");
const path = require("path");
const api = require("./lib/api");
const media = require("./lib/media");

const PORT = process.env.PORT || 4173;
const PUBLIC = path.join(__dirname, "public");
const THREE_PKG = path.join(__dirname, "node_modules", "three");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const send = (res, code, body, type) => {
  res.writeHead(code, { "Content-Type": type || "text/plain" });
  res.end(body);
};

http
  .createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url.startsWith("/api/") && (await api.handle(req, res, url))) return;
    if (media.handle(req, res, url)) return;   // walkthrough footage, Range-aware
    let file;
    if (url.startsWith("/three/")) {
      file = path.join(THREE_PKG, url.slice("/three/".length));
      if (!file.startsWith(THREE_PKG)) return send(res, 403, "forbidden");
    } else {
      file = path.join(PUBLIC, url === "/" ? "index.html" : url);
      if (!file.startsWith(PUBLIC)) return send(res, 403, "forbidden");
    }
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, "not found");
      send(res, 200, buf, TYPES[path.extname(file)] || "application/octet-stream");
    });
  })
  .listen(PORT, () => console.log(`dgtl-rent → http://localhost:${PORT}`));
