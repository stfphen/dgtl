"use strict";
/**
 * GET /media/* — the walkthrough footage, with HTTP Range support.
 *
 * Mounted by both server.js (dev) and serve.js (production), like lib/api.js.
 *
 * Why this is not just another static file:
 *   - Range is mandatory for video. Safari refuses to play an MP4 served without
 *     it, and every browser needs it to seek, which is all the scroll scrubber does.
 *     The static handlers read whole files into memory; a 25 MB video per request
 *     is the wrong shape anyway, so this streams.
 *   - The footage is NOT in git (the sites/ rule, and the prototypes/ lesson: big
 *     media in a repo is how a repo becomes unclonable). It lives in MEDIA_DIR,
 *     which on the VPS is a read-only bind mount (docker-compose.yml). When it is
 *     missing, /media/* is a plain 404 and the page falls back to the wireframe.
 */
const fs = require("fs");
const path = require("path");

const MEDIA_DIR = path.resolve(process.env.MEDIA_DIR || path.join(__dirname, "..", "media"));

const TYPES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

/** Parse a single "bytes=a-b" range. Multi-range is not supported (no browser
 *  asks a video element for one); anything unparseable is treated as absent. */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || "");
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start, end;
  if (m[1] === "") {           // suffix: last N bytes
    start = Math.max(0, size - parseInt(m[2], 10));
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  if (start > end || start >= size) return { unsatisfiable: true };
  return { start, end };
}

/** Returns true when it handled the request. */
function handle(req, res, url) {
  if (!url.startsWith("/media/")) return false;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SECURITY, Allow: "GET, HEAD" }).end();
    return true;
  }
  const file = path.resolve(MEDIA_DIR, "." + url.slice("/media".length));
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(MEDIA_DIR + path.sep) || !type) {
    res.writeHead(404, { ...SECURITY, "Content-Type": "text/plain" }).end("not found");
    return true;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { ...SECURITY, "Content-Type": "text/plain" }).end("not found");
      return;
    }
    const base = {
      ...SECURITY,
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      // Filenames are not fingerprinted, so revalidate rather than pin for a year;
      // the ETag makes the revalidation a cheap 304.
      "Cache-Control": "public, max-age=3600",
      ETag: `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`,
      "Last-Modified": st.mtime.toUTCString(),
    };
    if (req.headers["if-none-match"] === base.ETag) {
      res.writeHead(304, base).end();
      return;
    }
    const range = parseRange(req.headers.range, st.size);
    if (range && range.unsatisfiable) {
      res.writeHead(416, { ...base, "Content-Range": `bytes */${st.size}` }).end();
      return;
    }
    const { start, end } = range || { start: 0, end: st.size - 1 };
    res.writeHead(range ? 206 : 200, {
      ...base,
      "Content-Length": end - start + 1,
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${st.size}` } : {}),
    });
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
  });
  return true;
}

module.exports = { handle, parseRange, MEDIA_DIR };
