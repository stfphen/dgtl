#!/usr/bin/env node
"use strict";
/**
 * Tests for the lead endpoint. Node's built-in runner, no dev dependencies.
 *   node test/run.js      (or: npm test)
 *
 * Everything here runs against a temp LEADS_FILE with no mail transport
 * configured, so no test can send mail or touch a real lead list.
 */
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "dgtl-rent-test-"));
process.env.LEADS_FILE = path.join(TMP, "leads.jsonl");
process.env.MAIL_TO = "test@example.com";
process.env.MEDIA_DIR = path.join(TMP, "media");
// Guarantee the "none" transport regardless of the developer's shell.
delete process.env.RESEND_API_KEY;
delete process.env.SMTP_HOST;

const leads = require("../lib/leads");
const mailer = require("../lib/mailer");
const api = require("../lib/api");

const readLeads = () =>
  fs.existsSync(process.env.LEADS_FILE)
    ? fs.readFileSync(process.env.LEADS_FILE, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
    : [];

const GOOD = { name: "Ada Lovelace", email: "ada@example.com", phone: "+1 416 555 0134" };

/* ---- validation --------------------------------------------------------- */

test("accepts a well-formed lead", () => {
  const r = leads.validate(GOOD);
  assert.equal(r.ok, true);
  assert.equal(r.lead.email, "ada@example.com");
  assert.equal(r.lead.kind, "list");
});

test("lowercases email and trims whitespace", () => {
  const r = leads.validate({ ...GOOD, email: "  ADA@Example.COM  ", name: "  Ada  " });
  assert.equal(r.lead.email, "ada@example.com");
  assert.equal(r.lead.name, "Ada");
});

test("rejects the fields we actually require", () => {
  const cases = [
    [{ ...GOOD, name: "A" }, "name"],
    [{ ...GOOD, email: "not-an-email" }, "email"],
    [{ ...GOOD, email: "no@tld" }, "email"],
    [{ ...GOOD, email: "" }, "email"],
    [{ ...GOOD, phone: "n/a" }, "phone"],
    [{ ...GOOD, phone: "12345" }, "phone"],       // too few digits
    [{ ...GOOD, phone: "" }, "phone"],
  ];
  for (const [input, field] of cases) {
    const r = leads.validate(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.field, field, JSON.stringify(input));
  }
});

test("strips CR/LF so a lead cannot inject mail headers", () => {
  // "Bcc:" surviving as literal text inside a subject or body line is harmless.
  // The property that matters is that the newline is gone, so the value can
  // never terminate the Subject header and start a real Bcc one.
  const r = leads.validate({ ...GOOD, name: "Ada\r\nBcc: victim@example.com" });
  assert.equal(r.ok, true);
  assert.ok(!/[\r\n]/.test(r.lead.name), "name still contains a newline");

  const { subject } = leads.compose(r.lead);
  assert.ok(!/[\r\n]/.test(subject), "subject still contains a newline");
  assert.ok(subject.includes("Bcc: victim@example.com"), "the text itself is kept, just defanged");

  // Same guarantee on the address, which is the field that reaches RCPT TO.
  assert.equal(leads.validate({ ...GOOD, email: "a@b.com\r\nRCPT TO:<x@y.com>" }).ok, false);
});

test("no transport configured is reported, not guessed", () => {
  assert.equal(mailer.provider(), "none");
  assert.equal(mailer.configured(), false);
});

/* ---- pipeline ----------------------------------------------------------- */

test("persists before it tries to mail, and says 'recorded' when it cannot", async () => {
  const before = readLeads().length;
  const r = await leads.submit({ ...GOOD, email: "persist@example.com" });
  assert.equal(r.status, "recorded");            // written, but nobody emailed
  const after = readLeads();
  assert.equal(after.length, before + 1);
  assert.equal(after[after.length - 1].email, "persist@example.com");
});

test("an invalid lead is never written to disk", async () => {
  const before = readLeads().length;
  const r = await leads.submit({ ...GOOD, email: "bad" });
  assert.equal(r.status, "invalid");
  assert.equal(readLeads().length, before);
});

/* ---- HTTP --------------------------------------------------------------- */

function withServer(fn) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      const url = req.url.split("?")[0];
      if (!(await api.handle(req, res, url))) res.writeHead(404).end();
    });
    srv.listen(0, "127.0.0.1", async () => {
      const port = srv.address().port;
      try {
        await fn((p, opts) => post(port, p, opts));
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        srv.close();
      }
    });
  });
}

function post(port, body, { method = "POST", ip = "203.0.113.9", path: p = "/api/lead" } = {}) {
  return new Promise((resolve, reject) => {
    const payload = typeof body === "string" ? body : JSON.stringify(body);
    const req = http.request(
      { port, host: "127.0.0.1", path: p, method,
        headers: { "Content-Type": "application/json", "X-Forwarded-For": ip,
                   "Content-Length": Buffer.byteLength(payload) } },
      (res) => {
        let out = "";
        res.on("data", (d) => (out += d));
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(out); } catch (_) {}
          resolve({ status: res.statusCode, body: json, raw: out });
        });
      }
    );
    req.on("error", reject);
    req.end(payload);
  });
}

test("POST /api/lead records a good lead", async () => {
  await withServer(async (send) => {
    const before = readLeads().length;
    const r = await send({ ...GOOD, email: "http@example.com" }, { ip: "198.51.100.1" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.status, "recorded");
    assert.equal(readLeads().length, before + 1);
  });
});

test("a bad field comes back as 400 naming the field", async () => {
  await withServer(async (send) => {
    const r = await send({ ...GOOD, email: "nope" }, { ip: "198.51.100.2" });
    assert.equal(r.status, 400);
    assert.equal(r.body.ok, false);
    assert.equal(r.body.field, "email");
  });
});

test("the honeypot answers 200 but writes nothing", async () => {
  await withServer(async (send) => {
    const before = readLeads().length;
    const r = await send({ ...GOOD, company_website: "http://spam.example" }, { ip: "198.51.100.3" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(readLeads().length, before, "honeypot submission must not be persisted");
  });
});

test("rate limit kicks in per IP and does not punish a different IP", async () => {
  await withServer(async (send) => {
    const ip = "198.51.100.4";
    const codes = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await send({ ...GOOD, email: `rl${i}@example.com` }, { ip })).status);
    }
    assert.equal(codes.filter((c) => c === 200).length, 5, "first five accepted");
    assert.ok(codes.slice(5).every((c) => c === 429), "the rest rejected: " + codes.join(","));

    const other = await send(GOOD, { ip: "198.51.100.5" });
    assert.equal(other.status, 200, "a different IP is unaffected");
  });
});

test("GET is refused; malformed JSON is a 400, not a crash", async () => {
  await withServer(async (send) => {
    assert.equal((await send({}, { method: "GET", ip: "198.51.100.6" })).status, 405);
    assert.equal((await send("{not json", { ip: "198.51.100.7" })).status, 400);
  });
});

test("an oversized body gets a 413, not an empty reply", async () => {
  // Regression: destroying the request on overflow closed the socket before the
  // response was written, so the client saw a network error instead of a reason.
  await withServer(async (send) => {
    const r = await send({ name: "x".repeat(20000), email: "a@b.com", phone: "4165550100" },
      { ip: "198.51.100.9" });
    assert.equal(r.status, 413);
    assert.equal(r.body && r.body.ok, false);
  });
});

test("/api/health reports the transport", async () => {
  await withServer(async (send) => {
    const r = await send({}, { method: "GET", path: "/api/health", ip: "198.51.100.8" });
    assert.equal(r.status, 200);
    assert.equal(r.body.mail, "none");
    assert.equal(r.body.to, "test@example.com");
  });
});

/* ---- /media (walkthrough footage) --------------------------------------- */

const media = require("../lib/media");

function getMedia(urlPath, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      if (!media.handle(req, res, decodeURIComponent(req.url.split("?")[0]))) res.writeHead(404).end();
    });
    srv.listen(0, "127.0.0.1", () => {
      const r = http.request({ port: srv.address().port, host: "127.0.0.1", path: urlPath, method, headers },
        (res) => {
          const chunks = [];
          res.on("data", (d) => chunks.push(d));
          res.on("end", () => { srv.close(); resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }); });
        });
      r.on("error", (e) => { srv.close(); reject(e); });
      r.end();
    });
  });
}

const CLIP = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
fs.mkdirSync(process.env.MEDIA_DIR, { recursive: true });
fs.writeFileSync(path.join(process.env.MEDIA_DIR, "walk.mp4"), CLIP);

test("media: whole file advertises byte ranges", async () => {
  const r = await getMedia("/media/walk.mp4");
  assert.equal(r.status, 200);
  assert.equal(r.headers["accept-ranges"], "bytes");
  assert.equal(r.headers["content-type"], "video/mp4");
  assert.equal(r.body.length, 1000);
});

test("media: a range request gets exactly those bytes as a 206", async () => {
  // Safari will not play an MP4 without this, and seeking — all the scrubber
  // does — is nothing but range requests.
  const r = await getMedia("/media/walk.mp4", { Range: "bytes=100-199" });
  assert.equal(r.status, 206);
  assert.equal(r.headers["content-range"], "bytes 100-199/1000");
  assert.deepEqual(r.body, CLIP.subarray(100, 200));
  const open = await getMedia("/media/walk.mp4", { Range: "bytes=990-" });
  assert.equal(open.headers["content-range"], "bytes 990-999/1000");
  const suffix = await getMedia("/media/walk.mp4", { Range: "bytes=-10" });
  assert.deepEqual(suffix.body, CLIP.subarray(990));
});

test("media: an unsatisfiable range is a 416, not a crash", async () => {
  const r = await getMedia("/media/walk.mp4", { Range: "bytes=5000-6000" });
  assert.equal(r.status, 416);
  assert.equal(r.headers["content-range"], "bytes */1000");
});

test("media: no traversal, no unknown types, missing footage is a plain 404", async () => {
  fs.writeFileSync(path.join(TMP, "secret.mp4"), "x");
  assert.equal((await getMedia("/media/../secret.mp4")).status, 404);
  assert.equal((await getMedia("/media/%2e%2e/secret.mp4")).status, 404);
  fs.writeFileSync(path.join(process.env.MEDIA_DIR, "notes.txt"), "x");
  assert.equal((await getMedia("/media/notes.txt")).status, 404);
  assert.equal((await getMedia("/media/walk-720x1280.mp4")).status, 404);
  assert.equal((await getMedia("/media/walk.mp4", {}, "POST")).status, 405);
});

process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
