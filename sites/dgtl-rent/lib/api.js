"use strict";
/**
 * The one dynamic surface on the site: POST /api/lead.
 *
 * Mounted by both server.js (dev, serves public/) and serve.js (production,
 * serves dist/) so the endpoint QA'd locally is byte-for-byte the one running
 * on the VPS.
 *
 * This is an unauthenticated public endpoint on the open internet, so it
 * carries the three cheap defences that matter and none of the expensive ones:
 * a body-size cap, a per-IP rate limit, and a honeypot. No CAPTCHA — a form
 * this small is not worth the friction.
 */
const leads = require("./leads");
const mailer = require("./mailer");

const MAX_BODY = 16 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;

/* In-memory, per-process. Enough for one container behind Traefik; if this ever
   runs more than one replica the limit becomes per-replica, which is a fine
   trade for not introducing Redis to a page with one form. */
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const seen = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  // Unbounded growth is the failure mode of a naive Map limiter under a flood.
  // Sweep opportunistically rather than on a timer.
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  }
  if (seen.length >= MAX_PER_WINDOW) {
    hits.set(ip, seen);
    return true;
  }
  seen.push(now);
  hits.set(ip, seen);
  return false;
}

/**
 * Behind Coolify's Traefik the socket address is the proxy, so the client IP
 * arrives in X-Forwarded-For. Take the FIRST entry (the original client);
 * later entries are the proxies. Trusted only because nothing else can reach
 * the container port — do not expose this app directly.
 */
function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

function json(res, code, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    const chunks = [];
    req.on("data", (c) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) {
        // Stop accumulating, but do NOT destroy the request here — the caller
        // still has to write a 413, and a destroyed socket swallows it, leaving
        // the client with an empty reply it can only read as a network fault.
        done = true;
        req.pause();
        reject(Object.assign(new Error("body too large"), { code: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => !done && resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", (e) => !done && reject(e));
  });
}

function parse(raw, contentType) {
  if (/application\/json/i.test(contentType || "")) return JSON.parse(raw);
  // A plain <form> POST is the no-JavaScript fallback path.
  const out = {};
  for (const [k, v] of new URLSearchParams(raw)) out[k] = v;
  return out;
}

/**
 * @returns {boolean} true if this request was handled here.
 */
async function handle(req, res, url) {
  if (url === "/api/health") {
    json(res, 200, { ok: true, mail: mailer.provider(), to: leads.MAIL_TO });
    return true;
  }
  if (url !== "/api/lead") return false;

  if (req.method !== "POST") {
    json(res, 405, { ok: false, message: "POST only." });
    return true;
  }

  try {
    if (rateLimited(clientIp(req))) {
      json(res, 429, { ok: false, message: "Too many submissions. Try again shortly." });
      return true;
    }

    const input = parse(await readBody(req), req.headers["content-type"]);

    // Honeypot: a field hidden from humans and irresistible to form bots.
    // Answer 200 so the bot books a success and does not retry with variations;
    // nothing is persisted and nothing is emailed.
    if (String(input.company_website || "").trim()) {
      json(res, 200, { ok: true, status: "sent" });
      return true;
    }

    const result = await leads.submit(input);

    if (result.status === "invalid") {
      json(res, 400, { ok: false, field: result.field, message: result.message });
    } else if (result.status === "error") {
      json(res, 500, { ok: false, message: result.message });
    } else {
      // "recorded" is a success for the visitor — we have their details — but
      // it is reported distinctly so QA can tell a working mail path from a
      // silently broken one without reading container logs.
      json(res, 200, { ok: true, status: result.status });
    }
  } catch (e) {
    if (e && e.code === 413) {
      // Answer, then hang up: the client is mid-upload and will keep sending
      // into a request we have stopped reading.
      res.setHeader("Connection", "close");
      json(res, 413, { ok: false, message: "That was too long." });
      res.on("finish", () => req.destroy());
    }
    else if (e instanceof SyntaxError) json(res, 400, { ok: false, message: "Malformed request." });
    else {
      console.error("[api] /api/lead failed:", e);
      json(res, 500, { ok: false, message: "Something went wrong on our end." });
    }
  }
  return true;
}

module.exports = { handle };
