#!/usr/bin/env node
"use strict";
/**
 * Production server — serves the built dist/ plus POST /api/lead.
 *
 * The site was designed to be a pure static upload, and dist/ still is: drop it
 * on any host and everything works except the form, which degrades to telling
 * the visitor it is unconfigured. This process exists only because the contact
 * form needs somewhere to send from. Keep that split — if a change makes dist/
 * unusable on its own, it belongs in serve.js instead.
 *
 * Run behind Coolify's Traefik, which terminates TLS. No TLS here on purpose.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const api = require("./lib/api");
const media = require("./lib/media");

const PORT = parseInt(process.env.PORT || "8080", 10);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = path.resolve(process.env.SERVE_ROOT || path.join(__dirname, "dist"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".bin": "application/octet-stream",
};

if (!fs.existsSync(path.join(ROOT, "index.html"))) {
  console.error(`✗ ${ROOT}/index.html missing — run 'npm run build' first.`);
  process.exit(1);
}

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
};

http
  .createServer(async (req, res) => {
    let url;
    try {
      url = decodeURIComponent(req.url.split("?")[0]);
    } catch (_) {
      res.writeHead(400).end("bad request"); // malformed percent-encoding
      return;
    }

    if (url.startsWith("/api/") && (await api.handle(req, res, url))) return;
    // Walkthrough footage: streamed with Range from MEDIA_DIR (a bind mount on the
    // VPS — the video is not in git and not in the image). See lib/media.js.
    if (media.handle(req, res, url)) return;

    // Resolve, then confirm the result is still inside ROOT. Checking the
    // string before normalisation lets "/../" through on some inputs.
    const file = path.resolve(ROOT, "." + (url === "/" ? "/index.html" : url));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      res.writeHead(403, SECURITY).end("forbidden");
      return;
    }

    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { ...SECURITY, "Content-Type": "text/plain" }).end("not found");
        return;
      }
      const ext = path.extname(file);
      res.writeHead(200, {
        ...SECURITY,
        "Content-Type": TYPES[ext] || "application/octet-stream",
        // Fingerprint-free filenames, so only the immutable vendor bundle is
        // cached hard; the page itself must be revalidated or a deploy is invisible.
        "Cache-Control": url.startsWith("/vendor/")
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      });
      res.end(buf);
    });
  })
  .listen(PORT, HOST, () => {
    const mailer = require("./lib/mailer");
    const leads = require("./lib/leads");
    console.log(`dgtl-rent serving ${ROOT} on http://${HOST}:${PORT}`);
    console.log(`  mail transport : ${mailer.provider()}`);
    console.log(`  leads to       : ${leads.MAIL_TO}`);
    console.log(`  leads file     : ${leads.LEADS_FILE}`);
    const walk = path.join(media.MEDIA_DIR, "walk-1280x720.mp4");
    console.log(`  media          : ${media.MEDIA_DIR}${fs.existsSync(walk) ? "" : "  (no footage — page falls back to wireframe)"}`);
    if (!mailer.configured()) {
      console.warn("  !  No mail transport configured — leads are recorded to disk only.");
    }
  });

// Traefik/Docker send SIGTERM on redeploy; without this the container waits out
// the 10s kill timeout on every deploy.
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
